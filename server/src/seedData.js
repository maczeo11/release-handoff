import { ObjectId } from "mongodb";
import { DEFAULT_CHECKS } from "./domain.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Stable IDs and definitions make the seed idempotent: each run replaces the
// same five demo releases without touching any other documents.
const SEED_RELEASES = [
  {
    id: "660000000000000000000001",
    key: "payments",
    service: "payments-api",
    version: "2.4.0",
    environment: "production",
    owner: "Maya Chen",
    prUrl: "https://github.com/acme/payments-api/pull/482",
    notes: "Deploy window 10:00 UTC. Rollback dashboard pinned in #payments-oncall.",
    ageMs: 9 * HOUR,
    completed: ["Smoke test", "Monitoring healthy", "Handoff communicated"],
    events: [
      { status: "planned", afterMs: 0 },
      {
        status: "deployed",
        afterMs: 25 * MINUTE,
        reason: "Production deploy completed via pipeline #1842.",
      },
    ],
  },
  {
    id: "660000000000000000000002",
    key: "dashboard",
    service: "web-dashboard",
    version: "1.8.2",
    environment: "production",
    owner: "Liam Patel",
    prUrl: "https://github.com/acme/web-dashboard/pull/219",
    notes: "Static assets purged after rollout. Handoff posted in #release-updates.",
    ageMs: DAY + 2 * HOUR,
    completed: ["Smoke test", "Monitoring healthy", "Handoff communicated"],
    events: [
      { status: "planned", afterMs: 0 },
      {
        status: "deployed",
        afterMs: 30 * MINUTE,
        reason: "Rollout finished and CDN cache purged.",
      },
      {
        status: "verified",
        afterMs: 75 * MINUTE,
        reason: "Smoke tests and monitoring confirmed healthy for 45 minutes.",
      },
    ],
  },
  {
    id: "660000000000000000000003",
    key: "notifications",
    service: "notifications-worker",
    version: "0.9.1",
    environment: "staging",
    owner: "Sofia Alvarez",
    prUrl: "https://github.com/acme/notifications-worker/pull/87",
    notes: "Canary only. Retry metrics looked noisy right after deploy.",
    ageMs: 2 * DAY + 4 * HOUR,
    completed: ["Smoke test"],
    events: [
      { status: "planned", afterMs: 0 },
      {
        status: "deployed",
        afterMs: 18 * MINUTE,
        reason: "Canary deployed to one staging worker.",
      },
      {
        status: "rolled_back",
        afterMs: 52 * MINUTE,
        reason: "Elevated retry failures in staging; reverted to 0.9.0.",
      },
    ],
  },
  {
    id: "660000000000000000000004",
    key: "auth",
    service: "auth-service",
    version: "4.0.0-rc.1",
    environment: "staging",
    owner: "Noah Williams",
    prUrl: "https://github.com/acme/auth-service/pull/611",
    notes: "Release candidate for token rotation. Waiting on a monitoring soak.",
    ageMs: 3 * DAY + 5 * HOUR,
    completed: ["Smoke test"],
    events: [
      { status: "planned", afterMs: 0 },
      {
        status: "deployed",
        afterMs: 20 * MINUTE,
        reason: "Canary deployed to 25% of staging traffic.",
      },
    ],
  },
  {
    id: "660000000000000000000005",
    key: "search",
    service: "search-indexer",
    version: "3.1.0",
    environment: "development",
    owner: "Priya Nair",
    prUrl: "",
    notes: "Initial development rollout for the new ranking pipeline.",
    ageMs: 4 * DAY + 6 * HOUR,
    completed: [],
    events: [{ status: "planned", afterMs: 0 }],
  },
];

export function buildSeedReleases(now = new Date()) {
  return SEED_RELEASES.map((seed) => {
    const createdAt = new Date(now.getTime() - seed.ageMs);
    const timeline = seed.events.map((event, index) => ({
      id: `${seed.key}-event-${index + 1}`,
      status: event.status,
      reason: event.reason ?? "",
      createdAt: new Date(createdAt.getTime() + event.afterMs),
    }));
    const checklist = DEFAULT_CHECKS.map((check, index) => ({
      id: `${seed.key}-check-${index + 1}`,
      label: check.label,
      required: check.required,
      completed: seed.completed.includes(check.label),
    }));
    const lastEvent = timeline[timeline.length - 1];

    return {
      _id: new ObjectId(seed.id),
      service: seed.service,
      version: seed.version,
      environment: seed.environment,
      owner: seed.owner,
      prUrl: seed.prUrl,
      notes: seed.notes,
      status: lastEvent.status,
      checklist,
      timeline,
      createdAt,
      updatedAt: lastEvent.createdAt,
    };
  });
}

export async function seedReleases(collection, now = new Date()) {
  const documents = buildSeedReleases(now);
  for (const document of documents) {
    await collection.replaceOne({ _id: document._id }, document, { upsert: true });
  }
  return documents;
}
