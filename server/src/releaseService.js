import { randomUUID } from "node:crypto";
import {
  ALLOWED_TRANSITIONS,
  EDITABLE_CHECKLIST_STATUSES,
  buildNewRelease,
  parseChecklistUpdate,
  parseCreateRelease,
  parseListFilters,
  parseObjectId,
  parseStatusUpdate,
  requiredIncomplete,
  toRelease,
} from "./domain.js";
import { ApiError } from "./errors.js";

const MAX_STATUS_WRITE_ATTEMPTS = 2;

function releaseNotFound() {
  return new ApiError(404, "RELEASE_NOT_FOUND", "Release not found.");
}

// The filter is the heart of the concurrency guarantee: MongoDB only applies
// the update when the release is still in a state that allows the transition.
function transitionFilter(_id, targetStatus) {
  switch (targetStatus) {
    case "deployed":
      return { _id, status: "planned" };
    case "verified":
      return {
        _id,
        status: "deployed",
        checklist: { $not: { $elemMatch: { required: true, completed: false } } },
      };
    case "rolled_back":
      return { _id, status: { $in: ["deployed", "verified"] } };
    default:
      // "planned" is never a transition target.
      return { _id, status: { $in: [] } };
  }
}

function describeTransitionFailure(current, targetStatus) {
  if (current.status === targetStatus) {
    return new ApiError(
      409,
      "INVALID_TRANSITION",
      `Release is already ${targetStatus}; no-op status changes are not allowed.`,
    );
  }

  const allowed = ALLOWED_TRANSITIONS[current.status] ?? [];
  if (!allowed.includes(targetStatus)) {
    if (current.status === "rolled_back") {
      return new ApiError(
        409,
        "INVALID_TRANSITION",
        "A rolled-back release is terminal and cannot change status.",
      );
    }
    return new ApiError(
      409,
      "INVALID_TRANSITION",
      `Cannot change status from ${current.status} to ${targetStatus}.`,
    );
  }

  if (targetStatus === "verified") {
    const pending = requiredIncomplete(current);
    if (pending.length > 0) {
      return new ApiError(
        409,
        "INCOMPLETE_CHECKS",
        `Required checks must be completed before verification. Pending: ${pending
          .map((item) => item.label)
          .join(", ")}.`,
      );
    }
  }

  return new ApiError(
    409,
    "CONFLICT",
    "The release changed while updating its status. Please retry.",
  );
}

export function createReleaseService(collection) {
  async function findReleaseOrThrow(_id) {
    const release = await collection.findOne({ _id });
    if (!release) {
      throw releaseNotFound();
    }
    return release;
  }

  return {
    async listReleases(query) {
      const filter = parseListFilters(query);
      const documents = await collection
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .toArray();
      return documents.map(toRelease);
    },

    async getRelease(id) {
      const _id = parseObjectId(id);
      const release = await findReleaseOrThrow(_id);
      return toRelease(release);
    },

    async createRelease(body) {
      const input = parseCreateRelease(body);
      const document = buildNewRelease(input, new Date());
      const result = await collection.insertOne(document);
      return toRelease({ ...document, _id: result.insertedId });
    },

    async updateChecklistItem(id, checkId, body) {
      const _id = parseObjectId(id);
      const { completed } = parseChecklistUpdate(body);

      // Conditional update: only matches while the release is editable and the
      // check exists, so a concurrent verification cannot be bypassed later.
      const updated = await collection.findOneAndUpdate(
        {
          _id,
          status: { $in: EDITABLE_CHECKLIST_STATUSES },
          "checklist.id": checkId,
        },
        {
          $set: {
            "checklist.$.completed": completed,
            updatedAt: new Date(),
          },
        },
        { returnDocument: "after", includeResultMetadata: false },
      );
      if (updated) {
        return toRelease(updated);
      }

      // The write matched nothing; inspect the current document for the reason.
      const current = await findReleaseOrThrow(_id);
      const checkExists = current.checklist.some((item) => item.id === checkId);
      if (!checkExists) {
        throw new ApiError(404, "CHECK_NOT_FOUND", "Checklist item not found.");
      }
      if (!EDITABLE_CHECKLIST_STATUSES.includes(current.status)) {
        throw new ApiError(
          409,
          "CHECKLIST_LOCKED",
          `Checklist items cannot be changed after a release is ${current.status}.`,
        );
      }
      throw new ApiError(
        409,
        "CONFLICT",
        "The release changed while updating the checklist item. Please retry.",
      );
    },

    async updateStatus(id, body) {
      const _id = parseObjectId(id);
      const { status: targetStatus, reason } = parseStatusUpdate(body);
      const now = new Date();
      const event = {
        id: randomUUID(),
        status: targetStatus,
        reason,
        createdAt: now,
      };
      const filter = transitionFilter(_id, targetStatus);

      // A verification that raced with the final required check being completed
      // gets one retry; every attempt is still guarded by the same condition.
      for (let attempt = 0; attempt < MAX_STATUS_WRITE_ATTEMPTS; attempt += 1) {
        const updated = await collection.findOneAndUpdate(
          filter,
          {
            $set: { status: targetStatus, updatedAt: now },
            $push: { timeline: event },
          },
          { returnDocument: "after", includeResultMetadata: false },
        );
        if (updated) {
          return toRelease(updated);
        }

        const current = await findReleaseOrThrow(_id);
        const checksCompletedMeanwhile =
          targetStatus === "verified" &&
          current.status === "deployed" &&
          requiredIncomplete(current).length === 0;

        if (!checksCompletedMeanwhile) {
          throw describeTransitionFailure(current, targetStatus);
        }
      }

      throw new ApiError(
        409,
        "CONFLICT",
        "The release changed while updating its status. Please retry.",
      );
    },
  };
}
