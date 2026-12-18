import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { ObjectId } from "mongodb";
import { createApp } from "../src/app.js";
import { connectToDatabase } from "../src/db.js";
import { ALLOWED_TRANSITIONS, DEFAULT_CHECKS, ENVIRONMENTS, STATUSES } from "../src/domain.js";
import { buildSeedReleases, seedReleases } from "../src/seedData.js";
import {
  TEST_CORS_ORIGIN,
  createRelease,
  delay,
  getCheck,
  listen,
  releasePayload,
  request,
  startTestEnvironment,
} from "./helpers.js";

let env;
let baseUrl;
let releases;

const RELEASE_KEYS = [
  "id",
  "service",
  "version",
  "environment",
  "owner",
  "prUrl",
  "notes",
  "status",
  "checklist",
  "timeline",
  "createdAt",
  "updatedAt",
];
const CHECK_KEYS = ["id", "label", "required", "completed"];
const EVENT_KEYS = ["id", "status", "reason", "createdAt"];

before(async () => {
  env = await startTestEnvironment();
  baseUrl = env.baseUrl;
  releases = env.releases;
});

beforeEach(async () => {
  await env.reset();
});

after(async () => {
  await env.close();
});

function assertIsoDate(value) {
  assert.equal(typeof value, "string");
  assert.match(value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(!Number.isNaN(Date.parse(value)), `Expected a valid date, got ${value}`);
}

function assertError(response, status, code) {
  assert.equal(
    response.status,
    status,
    `Expected HTTP ${status}, got ${response.status}: ${response.text}`,
  );
  assert.ok(response.body, "Error response must contain JSON");
  assert.deepEqual(Object.keys(response.body), ["error"]);
  assert.deepEqual(Object.keys(response.body.error).sort(), ["code", "message"]);
  assert.equal(typeof response.body.error.message, "string");
  assert.ok(response.body.error.message.length > 0);
  assert.equal(typeof response.body.error.code, "string");
  if (code) {
    assert.equal(response.body.error.code, code);
  }
}

function assertReleaseShape(release) {
  assert.deepEqual(Object.keys(release).sort(), [...RELEASE_KEYS].sort());
  assert.match(release.id, /^[0-9a-f]{24}$/);
  assert.ok(ENVIRONMENTS.includes(release.environment));
  assert.ok(STATUSES.includes(release.status));
  assert.equal(typeof release.service, "string");
  assert.equal(typeof release.version, "string");
  assert.equal(typeof release.owner, "string");
  assert.equal(typeof release.prUrl, "string");
  assert.equal(typeof release.notes, "string");
  assert.ok(Array.isArray(release.checklist));
  for (const item of release.checklist) {
    assert.deepEqual(Object.keys(item).sort(), [...CHECK_KEYS].sort());
    assert.equal(typeof item.id, "string");
    assert.ok(item.id.length > 0);
    assert.equal(typeof item.label, "string");
    assert.equal(typeof item.required, "boolean");
    assert.equal(typeof item.completed, "boolean");
  }
  assert.ok(Array.isArray(release.timeline));
  assert.ok(release.timeline.length >= 1);
  for (const event of release.timeline) {
    assert.deepEqual(Object.keys(event).sort(), [...EVENT_KEYS].sort());
    assert.equal(typeof event.id, "string");
    assert.ok(event.id.length > 0);
    assert.equal(typeof event.status, "string");
    assert.equal(typeof event.reason, "string");
    assertIsoDate(event.createdAt);
  }
  assertIsoDate(release.createdAt);
  assertIsoDate(release.updatedAt);
}

async function getRelease(id) {
  const response = await request(baseUrl, "GET", `/api/releases/${id}`);
  assert.equal(response.status, 200, response.text);
  return response.body.release;
}

function patchCheck(id, checkId, body) {
  return request(baseUrl, "PATCH", `/api/releases/${id}/checklist/${checkId}`, { body });
}

function patchStatus(id, body) {
  return request(baseUrl, "PATCH", `/api/releases/${id}/status`, { body });
}

async function completeRequiredChecks(id) {
  let release = await getRelease(id);
  for (const check of release.checklist.filter((item) => item.required)) {
    const response = await patchCheck(id, check.id, { completed: true });
    assert.equal(response.status, 200, response.text);
    release = response.body.release;
  }
  return release;
}

function createFlakyCollection(collection) {
  const failures = new Map();
  const proxy = new Proxy(collection, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== "function") {
        return value;
      }
      return (...args) => {
        const remaining = failures.get(property) ?? 0;
        if (remaining > 0) {
          failures.set(property, remaining - 1);
          return Promise.reject(new Error(`Simulated ${String(property)} failure`));
        }
        return value.apply(target, args);
      };
    },
  });
  return {
    collection: proxy,
    failNext(method) {
      failures.set(method, (failures.get(method) ?? 0) + 1);
    },
  };
}

describe("health, CORS and unknown routes", () => {
  test("GET /api/health returns ok and allows the configured frontend origin", async () => {
    const response = await request(baseUrl, "GET", "/api/health", {
      headers: { Origin: TEST_CORS_ORIGIN },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { status: "ok" });
    assert.equal(response.headers.get("access-control-allow-origin"), TEST_CORS_ORIGIN);
  });

  test("blocks other origins and answers preflight requests", async () => {
    const blocked = await request(baseUrl, "GET", "/api/health", {
      headers: { Origin: "http://evil.example" },
    });
    assert.equal(blocked.status, 200);
    assert.equal(blocked.headers.get("access-control-allow-origin"), null);

    const preflight = await fetch(`${baseUrl}/api/releases`, {
      method: "OPTIONS",
      headers: {
        Origin: TEST_CORS_ORIGIN,
        "Access-Control-Request-Method": "PATCH",
        "Access-Control-Request-Headers": "Content-Type",
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), TEST_CORS_ORIGIN);
    assert.match(preflight.headers.get("access-control-allow-methods") ?? "", /PATCH/);
  });

  test("CORS origins are configurable per app", async () => {
    const customApp = await listen(
      createApp({ releases, corsOrigins: ["https://console.example.com"] }),
    );
    try {
      const allowed = await request(customApp.baseUrl, "GET", "/api/health", {
        headers: { Origin: "https://console.example.com" },
      });
      assert.equal(
        allowed.headers.get("access-control-allow-origin"),
        "https://console.example.com",
      );

      const previousDefault = await request(customApp.baseUrl, "GET", "/api/health", {
        headers: { Origin: TEST_CORS_ORIGIN },
      });
      assert.equal(previousDefault.headers.get("access-control-allow-origin"), null);
    } finally {
      await customApp.close();
    }
  });

  test("unknown routes return the standard 404 error shape", async () => {
    const response = await request(baseUrl, "GET", "/api/does-not-exist");
    assertError(response, 404, "NOT_FOUND");
  });
});

describe("POST /api/releases", () => {
  test("creates a planned release with default checks and timeline", async () => {
    const beforeCreate = Date.now();
    const response = await request(baseUrl, "POST", "/api/releases", {
      body: releasePayload(),
    });
    const afterCreate = Date.now();

    assert.equal(response.status, 201);
    assert.deepEqual(Object.keys(response.body), ["release"]);
    const release = response.body.release;
    assertReleaseShape(release);

    assert.equal(release.service, "payments-api");
    assert.equal(release.version, "1.0.0");
    assert.equal(release.environment, "production");
    assert.equal(release.owner, "Ada Lovelace");
    assert.equal(release.prUrl, "");
    assert.equal(release.notes, "");
    assert.equal(release.status, "planned");

    assert.deepEqual(
      release.checklist.map(({ label, required, completed }) => ({
        label,
        required,
        completed,
      })),
      [
        { label: "Smoke test", required: true, completed: false },
        { label: "Monitoring healthy", required: true, completed: false },
        { label: "Handoff communicated", required: false, completed: false },
      ],
    );
    assert.equal(new Set(release.checklist.map((item) => item.id)).size, 3);

    assert.equal(release.timeline.length, 1);
    assert.equal(release.timeline[0].status, "planned");
    assert.equal(release.timeline[0].reason, "");
    assert.equal(release.timeline[0].createdAt, release.createdAt);
    assert.equal(release.updatedAt, release.createdAt);
    const createdTime = Date.parse(release.createdAt);
    assert.ok(createdTime >= beforeCreate && createdTime <= afterCreate);

    const fetched = await getRelease(release.id);
    assert.deepEqual(fetched, release);

    const list = await request(baseUrl, "GET", "/api/releases");
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.releases, [release]);

    const stored = await releases.findOne({ _id: new ObjectId(release.id) });
    assert.ok(stored, "Release must be persisted in MongoDB");
    assert.equal(stored.status, "planned");
    assert.ok(stored.createdAt instanceof Date);
    assert.equal(await releases.countDocuments(), 1);
  });

  test("trims and stores optional prUrl and notes, including empty values", async () => {
    const full = await createRelease(baseUrl, {
      service: "  Payments API  ",
      version: " 2.0.0 ",
      environment: " staging ",
      owner: "  Grace Hopper  ",
      prUrl: " https://github.com/acme/payments/pull/12 ",
      notes: "  Handoff notes\nsecond line  ",
    });
    assert.equal(full.service, "Payments API");
    assert.equal(full.version, "2.0.0");
    assert.equal(full.environment, "staging");
    assert.equal(full.owner, "Grace Hopper");
    assert.equal(full.prUrl, "https://github.com/acme/payments/pull/12");
    assert.equal(full.notes, "Handoff notes\nsecond line");

    const emptyStrings = await createRelease(baseUrl, { prUrl: "", notes: "" });
    assert.equal(emptyStrings.prUrl, "");
    assert.equal(emptyStrings.notes, "");

    const omitted = await createRelease(baseUrl, {});
    assert.equal(omitted.prUrl, "");
    assert.equal(omitted.notes, "");
  });

  test("ignores client-controlled workflow fields", async () => {
    const response = await request(baseUrl, "POST", "/api/releases", {
      body: {
        ...releasePayload({ service: "workflow-guard" }),
        id: "not-a-mongo-id",
        status: "verified",
        checklist: [
          { id: "fake", label: "Fake check", required: false, completed: true },
        ],
        timeline: [
          {
            id: "fake",
            status: "verified",
            reason: "trust me",
            createdAt: "2000-01-01T00:00:00.000Z",
          },
        ],
        createdAt: "2000-01-01T00:00:00.000Z",
        updatedAt: "2000-01-01T00:00:00.000Z",
      },
    });

    assert.equal(response.status, 201);
    const release = response.body.release;
    assertReleaseShape(release);
    assert.notEqual(release.id, "not-a-mongo-id");
    assert.equal(release.status, "planned");
    assert.equal(release.checklist.length, DEFAULT_CHECKS.length);
    assert.deepEqual(
      release.checklist.map((item) => item.label),
      DEFAULT_CHECKS.map((check) => check.label),
    );
    assert.ok(release.checklist.every((item) => item.completed === false));
    assert.equal(release.timeline.length, 1);
    assert.equal(release.timeline[0].status, "planned");
    assert.notEqual(release.createdAt, "2000-01-01T00:00:00.000Z");
  });

  test("rejects invalid create payloads with 400 and stores nothing", async () => {
    const cases = [
      ["empty object", {}],
      [
        "missing service",
        { version: "1.0.0", environment: "production", owner: "Ada" },
      ],
      ["blank service", releasePayload({ service: "   " })],
      ["non-string service", releasePayload({ service: 42 })],
      ["too-long service", releasePayload({ service: "s".repeat(201) })],
      [
        "missing version",
        { service: "api", environment: "production", owner: "Ada" },
      ],
      ["blank version", releasePayload({ version: "  " })],
      ["non-string version", releasePayload({ version: 7 })],
      [
        "missing environment",
        { service: "api", version: "1.0.0", owner: "Ada" },
      ],
      ["invalid environment", releasePayload({ environment: "qa" })],
      ["wrong-case environment", releasePayload({ environment: "Production" })],
      ["non-string environment", releasePayload({ environment: 1 })],
      ["missing owner", { service: "api", version: "1.0.0", environment: "production" }],
      ["blank owner", releasePayload({ owner: " " })],
      ["non-string owner", releasePayload({ owner: ["Ada"] })],
      ["http prUrl", releasePayload({ prUrl: "http://github.com/acme/repo/pull/1" })],
      ["relative prUrl", releasePayload({ prUrl: "/acme/repo/pull/1" })],
      ["unparseable prUrl", releasePayload({ prUrl: "not a url" })],
      ["non-string prUrl", releasePayload({ prUrl: 123 })],
      ["non-string notes", releasePayload({ notes: ["note"] })],
      ["too-long notes", releasePayload({ notes: "x".repeat(10001) })],
    ];

    for (const [name, body] of cases) {
      const response = await request(baseUrl, "POST", "/api/releases", { body });
      assertError(response, 400, "VALIDATION_ERROR");
      assert.ok(response.body.error.message.length > 0, `${name} should explain the error`);
    }

    const arrayBody = await request(baseUrl, "POST", "/api/releases", { body: [] });
    assertError(arrayBody, 400, "VALIDATION_ERROR");

    const noBody = await request(baseUrl, "POST", "/api/releases");
    assertError(noBody, 400, "VALIDATION_ERROR");

    const plainText = await request(baseUrl, "POST", "/api/releases", {
      rawBody: "not json",
      headers: { "Content-Type": "text/plain" },
    });
    assertError(plainText, 400, "VALIDATION_ERROR");

    const malformed = await request(baseUrl, "POST", "/api/releases", {
      rawBody: '{"service": "payments-api",',
    });
    assertError(malformed, 400, "INVALID_JSON");

    assert.equal(await releases.countDocuments(), 0);
  });
});

describe("GET /api/releases", () => {
  test("returns an empty list when there are no releases", async () => {
    const response = await request(baseUrl, "GET", "/api/releases");
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { releases: [] });
  });

  test("returns newest first and filters by service, environment and status", async () => {
    const a = await createRelease(baseUrl, {
      service: "Payments API",
      environment: "production",
    });
    await delay(5);
    const b = await createRelease(baseUrl, {
      service: "payments-worker",
      environment: "staging",
    });
    await delay(5);
    const c = await createRelease(baseUrl, {
      service: "Search Indexer",
      environment: "production",
    });
    await delay(5);
    const d = await createRelease(baseUrl, {
      service: "Billing UI",
      environment: "development",
    });
    await delay(5);
    const e = await createRelease(baseUrl, {
      service: "payments.api",
      environment: "development",
    });
    const deployed = await patchStatus(a.id, { status: "deployed" });
    assert.equal(deployed.status, 200);

    const all = await request(baseUrl, "GET", "/api/releases");
    assert.equal(all.status, 200);
    assert.deepEqual(
      all.body.releases.map((release) => release.id),
      [e.id, d.id, c.id, b.id, a.id],
    );

    const payments = await request(baseUrl, "GET", "/api/releases?service=PAYMENTS");
    assert.deepEqual(
      payments.body.releases.map((release) => release.id),
      [e.id, b.id, a.id],
    );

    const worker = await request(baseUrl, "GET", "/api/releases?service=worker");
    assert.deepEqual(
      worker.body.releases.map((release) => release.id),
      [b.id],
    );

    const literalDot = await request(
      baseUrl,
      "GET",
      `/api/releases?service=${encodeURIComponent("payments.api")}`,
    );
    assert.deepEqual(
      literalDot.body.releases.map((release) => release.id),
      [e.id],
    );

    const regexCharacters = await request(
      baseUrl,
      "GET",
      `/api/releases?service=${encodeURIComponent(".*")}`,
    );
    assert.deepEqual(regexCharacters.body.releases, []);

    const production = await request(baseUrl, "GET", "/api/releases?environment=production");
    assert.deepEqual(
      production.body.releases.map((release) => release.id),
      [c.id, a.id],
    );

    const planned = await request(baseUrl, "GET", "/api/releases?status=planned");
    assert.deepEqual(
      planned.body.releases.map((release) => release.id),
      [e.id, d.id, c.id, b.id],
    );

    const deployedList = await request(baseUrl, "GET", "/api/releases?status=deployed");
    assert.deepEqual(
      deployedList.body.releases.map((release) => release.id),
      [a.id],
    );

    const combined = await request(
      baseUrl,
      "GET",
      "/api/releases?environment=production&status=deployed",
    );
    assert.deepEqual(
      combined.body.releases.map((release) => release.id),
      [a.id],
    );

    const noMatch = await request(
      baseUrl,
      "GET",
      "/api/releases?service=worker&environment=production",
    );
    assert.deepEqual(noMatch.body.releases, []);

    const blankService = await request(baseUrl, "GET", "/api/releases?service=%20%20");
    assert.equal(blankService.body.releases.length, 5);

    const badEnvironment = await request(baseUrl, "GET", "/api/releases?environment=qa");
    assertError(badEnvironment, 400, "VALIDATION_ERROR");

    const badStatus = await request(baseUrl, "GET", "/api/releases?status=shipped");
    assertError(badStatus, 400, "VALIDATION_ERROR");

    const repeatedStatus = await request(
      baseUrl,
      "GET",
      "/api/releases?status=planned&status=deployed",
    );
    assertError(repeatedStatus, 400, "VALIDATION_ERROR");
  });

  test("returns a release by id and rejects missing or malformed ids", async () => {
    const release = await createRelease(baseUrl, { service: "lookup-service" });

    const found = await request(baseUrl, "GET", `/api/releases/${release.id}`);
    assert.equal(found.status, 200);
    assert.deepEqual(found.body, { release });

    const missing = await request(
      baseUrl,
      "GET",
      "/api/releases/000000000000000000000000",
    );
    assertError(missing, 404, "RELEASE_NOT_FOUND");

    const malformed = await request(baseUrl, "GET", "/api/releases/not-an-object-id");
    assertError(malformed, 400, "INVALID_ID");

    const nonHex = await request(
      baseUrl,
      "GET",
      `/api/releases/${"z".repeat(24)}`,
    );
    assertError(nonHex, 400, "INVALID_ID");
  });
});

describe("PATCH /api/releases/:id/checklist/:checkId", () => {
  test("updates editable checklist items and persists the result", async () => {
    const release = await createRelease(baseUrl, { service: "checklist-service" });
    const smoke = getCheck(release, "Smoke test");
    const handoff = getCheck(release, "Handoff communicated");

    const checked = await patchCheck(release.id, smoke.id, { completed: true });
    assert.equal(checked.status, 200);
    assert.deepEqual(Object.keys(checked.body), ["release"]);
    const updated = checked.body.release;
    assertReleaseShape(updated);
    assert.equal(getCheck(updated, "Smoke test").completed, true);
    assert.equal(getCheck(updated, "Monitoring healthy").completed, false);
    assert.equal(getCheck(updated, "Handoff communicated").completed, false);
    assert.equal(updated.status, "planned");
    assert.equal(updated.timeline.length, 1);
    assert.deepEqual(
      updated.checklist.map((item) => item.id),
      release.checklist.map((item) => item.id),
    );
    assert.ok(Date.parse(updated.updatedAt) >= Date.parse(release.updatedAt));

    const fetched = await getRelease(release.id);
    assert.deepEqual(fetched, updated);

    const optionalOn = await patchCheck(release.id, handoff.id, { completed: true });
    assert.equal(optionalOn.status, 200);
    assert.equal(getCheck(optionalOn.body.release, "Handoff communicated").completed, true);

    const optionalOff = await patchCheck(release.id, handoff.id, { completed: false });
    assert.equal(optionalOff.status, 200);
    assert.equal(getCheck(optionalOff.body.release, "Handoff communicated").completed, false);
  });

  test("ignores non-checklist fields sent in the body", async () => {
    const release = await createRelease(baseUrl, { service: "mass-assignment-guard" });
    const smoke = getCheck(release, "Smoke test");

    const response = await patchCheck(release.id, smoke.id, {
      completed: true,
      status: "verified",
      label: "Renamed",
      required: false,
    });

    assert.equal(response.status, 200);
    const updated = response.body.release;
    assert.equal(updated.status, "planned");
    assert.equal(updated.timeline.length, 1);
    const check = getCheck(updated, "Smoke test");
    assert.equal(check.id, smoke.id);
    assert.equal(check.label, "Smoke test");
    assert.equal(check.required, true);
    assert.equal(check.completed, true);
  });

  test("allows checklist edits while a release is deployed", async () => {
    const release = await createRelease(baseUrl, { service: "deployed-checks" });
    const deployed = await patchStatus(release.id, { status: "deployed" });
    assert.equal(deployed.status, 200);

    const monitoring = getCheck(release, "Monitoring healthy");
    const response = await patchCheck(release.id, monitoring.id, { completed: true });
    assert.equal(response.status, 200);
    assert.equal(response.body.release.status, "deployed");
    assert.equal(getCheck(response.body.release, "Monitoring healthy").completed, true);
    assert.equal(response.body.release.timeline.length, 2);
  });

  test("rejects invalid payloads and missing releases or checks", async () => {
    const release = await createRelease(baseUrl, { service: "checklist-validation" });
    const smoke = getCheck(release, "Smoke test");

    const invalidBodies = [
      {},
      { completed: "true" },
      { completed: 1 },
      { completed: null },
      [],
    ];
    for (const body of invalidBodies) {
      const response = await patchCheck(release.id, smoke.id, body);
      assertError(response, 400, "VALIDATION_ERROR");
    }

    const noBody = await request(
      baseUrl,
      "PATCH",
      `/api/releases/${release.id}/checklist/${smoke.id}`,
    );
    assertError(noBody, 400, "VALIDATION_ERROR");

    const missingCheck = await patchCheck(release.id, "missing-check-id", {
      completed: true,
    });
    assertError(missingCheck, 404, "CHECK_NOT_FOUND");

    const missingRelease = await patchCheck(
      "000000000000000000000000",
      smoke.id,
      { completed: true },
    );
    assertError(missingRelease, 404, "RELEASE_NOT_FOUND");

    const malformedId = await patchCheck("not-an-id", smoke.id, { completed: true });
    assertError(malformedId, 400, "INVALID_ID");

    const unchanged = await getRelease(release.id);
    assert.deepEqual(unchanged, release);
  });

  test("locks the checklist after verification and after rollback", async () => {
    const release = await createRelease(baseUrl, { service: "locked-checks" });
    await completeRequiredChecks(release.id);
    const deployed = await patchStatus(release.id, { status: "deployed" });
    assert.equal(deployed.status, 200);
    const verified = await patchStatus(release.id, {
      status: "verified",
      reason: "Ready for handoff.",
    });
    assert.equal(verified.status, 200);
    const verifiedRelease = verified.body.release;
    const smoke = getCheck(verifiedRelease, "Smoke test");

    const afterVerified = await patchCheck(release.id, smoke.id, { completed: false });
    assertError(afterVerified, 409, "CHECKLIST_LOCKED");
    assert.deepEqual(await getRelease(release.id), verifiedRelease);

    const rolledBack = await patchStatus(release.id, {
      status: "rolled_back",
      reason: "Post-verification rollback.",
    });
    assert.equal(rolledBack.status, 200);
    const rolledBackRelease = rolledBack.body.release;

    const afterRollback = await patchCheck(release.id, smoke.id, { completed: false });
    assertError(afterRollback, 409, "CHECKLIST_LOCKED");
    assert.deepEqual(await getRelease(release.id), rolledBackRelease);
  });
});

describe("PATCH /api/releases/:id/status", () => {
  test("planned -> deployed appends a timeline event", async () => {
    const release = await createRelease(baseUrl, { service: "deploy-service" });

    const response = await patchStatus(release.id, {
      status: "deployed",
      reason: "  Rollout complete  ",
    });
    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(response.body), ["release"]);
    const updated = response.body.release;
    assertReleaseShape(updated);
    assert.equal(updated.status, "deployed");
    assert.equal(updated.createdAt, release.createdAt);
    assert.equal(updated.timeline.length, 2);
    assert.deepEqual(updated.timeline.map((event) => event.status), [
      "planned",
      "deployed",
    ]);
    assert.equal(updated.timeline[0].id, release.timeline[0].id);
    assert.equal(updated.timeline[1].reason, "Rollout complete");
    assertIsoDate(updated.timeline[1].createdAt);
    assert.notEqual(updated.timeline[1].id, updated.timeline[0].id);
    assert.equal(updated.updatedAt, updated.timeline[1].createdAt);
    assert.ok(
      Date.parse(updated.timeline[1].createdAt) >= Date.parse(release.updatedAt),
    );
    assert.deepEqual(await getRelease(release.id), updated);

    const second = await createRelease(baseUrl, { service: "deploy-no-reason" });
    const withoutReason = await patchStatus(second.id, { status: "deployed" });
    assert.equal(withoutReason.status, 200);
    assert.equal(withoutReason.body.release.status, "deployed");
    assert.equal(withoutReason.body.release.timeline[1].reason, "");
  });

  test("deployed -> verified requires every required check, then rollback is terminal", async () => {
    const release = await createRelease(baseUrl, { service: "verify-service" });
    const smoke = getCheck(release, "Smoke test");
    const monitoring = getCheck(release, "Monitoring healthy");

    const deployed = await patchStatus(release.id, { status: "deployed" });
    assert.equal(deployed.status, 200);

    const tooEarly = await patchStatus(release.id, { status: "verified" });
    assertError(tooEarly, 409, "INCOMPLETE_CHECKS");
    assert.match(tooEarly.body.error.message, /Smoke test/);
    assert.match(tooEarly.body.error.message, /Monitoring healthy/);
    assert.doesNotMatch(tooEarly.body.error.message, /Handoff communicated/);
    let current = await getRelease(release.id);
    assert.equal(current.status, "deployed");
    assert.equal(current.timeline.length, 2);

    const smokeDone = await patchCheck(release.id, smoke.id, { completed: true });
    assert.equal(smokeDone.status, 200);
    const stillPending = await patchStatus(release.id, { status: "verified" });
    assertError(stillPending, 409, "INCOMPLETE_CHECKS");
    assert.match(stillPending.body.error.message, /Monitoring healthy/);
    assert.doesNotMatch(stillPending.body.error.message, /Smoke test/);
    current = await getRelease(release.id);
    assert.equal(current.status, "deployed");
    assert.equal(current.timeline.length, 2);

    const monitoringDone = await patchCheck(release.id, monitoring.id, {
      completed: true,
    });
    assert.equal(monitoringDone.status, 200);
    assert.equal(
      getCheck(monitoringDone.body.release, "Handoff communicated").completed,
      false,
    );

    const verified = await patchStatus(release.id, {
      status: "verified",
      reason: "  Metrics stable for 15 minutes  ",
    });
    assert.equal(verified.status, 200);
    const verifiedRelease = verified.body.release;
    assert.equal(verifiedRelease.status, "verified");
    assert.deepEqual(verifiedRelease.timeline.map((event) => event.status), [
      "planned",
      "deployed",
      "verified",
    ]);
    assert.equal(verifiedRelease.timeline[2].reason, "Metrics stable for 15 minutes");
    assert.equal(verifiedRelease.updatedAt, verifiedRelease.timeline[2].createdAt);
    assert.equal(
      getCheck(verifiedRelease, "Handoff communicated").completed,
      false,
    );
    assert.deepEqual(await getRelease(release.id), verifiedRelease);

    const noOp = await patchStatus(release.id, { status: "verified" });
    assertError(noOp, 409, "INVALID_TRANSITION");
    assert.deepEqual(await getRelease(release.id), verifiedRelease);

    const backwards = await patchStatus(release.id, { status: "deployed" });
    assertError(backwards, 409, "INVALID_TRANSITION");
    assert.deepEqual(await getRelease(release.id), verifiedRelease);

    const rollbackMissingReason = await patchStatus(release.id, {
      status: "rolled_back",
    });
    assertError(rollbackMissingReason, 400, "VALIDATION_ERROR");
    const rollbackBlankReason = await patchStatus(release.id, {
      status: "rolled_back",
      reason: "   ",
    });
    assertError(rollbackBlankReason, 400, "VALIDATION_ERROR");
    const rollbackNumericReason = await patchStatus(release.id, {
      status: "rolled_back",
      reason: 123,
    });
    assertError(rollbackNumericReason, 400, "VALIDATION_ERROR");
    assert.deepEqual(await getRelease(release.id), verifiedRelease);

    const rolledBack = await patchStatus(release.id, {
      status: "rolled_back",
      reason: "  Regression found in checkout  ",
    });
    assert.equal(rolledBack.status, 200);
    const rolledBackRelease = rolledBack.body.release;
    assert.equal(rolledBackRelease.status, "rolled_back");
    assert.deepEqual(rolledBackRelease.timeline.map((event) => event.status), [
      "planned",
      "deployed",
      "verified",
      "rolled_back",
    ]);
    assert.equal(
      rolledBackRelease.timeline[3].reason,
      "Regression found in checkout",
    );
    assert.equal(rolledBackRelease.updatedAt, rolledBackRelease.timeline[3].createdAt);
    assert.deepEqual(await getRelease(release.id), rolledBackRelease);

    for (const target of STATUSES) {
      const body =
        target === "rolled_back"
          ? { status: target, reason: "trying again" }
          : { status: target };
      const response = await patchStatus(release.id, body);
      assertError(response, 409, "INVALID_TRANSITION");
      assert.deepEqual(await getRelease(release.id), rolledBackRelease);
    }
  });

  test("allows rollback from deployed and requires a reason", async () => {
    const release = await createRelease(baseUrl, { service: "rollback-service" });
    const deployed = await patchStatus(release.id, { status: "deployed" });
    assert.equal(deployed.status, 200);
    const deployedRelease = deployed.body.release;

    for (const body of [
      { status: "rolled_back" },
      { status: "rolled_back", reason: "" },
      { status: "rolled_back", reason: "   " },
      { status: "rolled_back", reason: 42 },
    ]) {
      const response = await patchStatus(release.id, body);
      assertError(response, 400, "VALIDATION_ERROR");
    }
    assert.deepEqual(await getRelease(release.id), deployedRelease);

    const rolledBack = await patchStatus(release.id, {
      status: "rolled_back",
      reason: "  Bad build  ",
    });
    assert.equal(rolledBack.status, 200);
    const finalRelease = rolledBack.body.release;
    assert.equal(finalRelease.status, "rolled_back");
    assert.deepEqual(finalRelease.timeline.map((event) => event.status), [
      "planned",
      "deployed",
      "rolled_back",
    ]);
    assert.equal(finalRelease.timeline[2].reason, "Bad build");
    assert.equal(finalRelease.updatedAt, finalRelease.timeline[2].createdAt);
    assert.deepEqual(await getRelease(release.id), finalRelease);
  });

  test("rejects every disallowed transition without changing the release", async () => {
    const release = await createRelease(baseUrl, { service: "transition-matrix" });
    let current = release;

    const expectRejected = async (body, status, code) => {
      const response = await patchStatus(release.id, body);
      assertError(response, status, code);
      const after = await getRelease(release.id);
      assert.deepEqual(after, current);
    };

    await expectRejected({ status: "planned" }, 409, "INVALID_TRANSITION");
    await expectRejected({ status: "verified" }, 409, "INVALID_TRANSITION");
    await expectRejected(
      { status: "rolled_back", reason: "Not deployed yet" },
      409,
      "INVALID_TRANSITION",
    );

    const deployed = await patchStatus(release.id, {
      status: "deployed",
      reason: "Deployed",
    });
    assert.equal(deployed.status, 200);
    current = deployed.body.release;
    await expectRejected({ status: "deployed" }, 409, "INVALID_TRANSITION");
    await expectRejected({ status: "planned" }, 409, "INVALID_TRANSITION");

    await completeRequiredChecks(release.id);
    current = await getRelease(release.id);
    const verified = await patchStatus(release.id, {
      status: "verified",
      reason: "Verified",
    });
    assert.equal(verified.status, 200);
    current = verified.body.release;
    await expectRejected({ status: "verified" }, 409, "INVALID_TRANSITION");
    await expectRejected({ status: "deployed" }, 409, "INVALID_TRANSITION");
    await expectRejected({ status: "planned" }, 409, "INVALID_TRANSITION");

    const rolledBack = await patchStatus(release.id, {
      status: "rolled_back",
      reason: "Done",
    });
    assert.equal(rolledBack.status, 200);
    current = rolledBack.body.release;
    for (const target of STATUSES) {
      const body =
        target === "rolled_back" ? { status: target, reason: "again" } : { status: target };
      await expectRejected(body, 409, "INVALID_TRANSITION");
    }
  });

  test("validates status input and reports missing or malformed releases", async () => {
    const release = await createRelease(baseUrl, { service: "status-validation" });
    const invalidBodies = [
      {},
      { status: "shipped" },
      { status: "VERIFIED" },
      { status: 42 },
      { status: "" },
      { status: "verified", reason: 99 },
      { status: "deployed", reason: "x".repeat(2001) },
      { status: "rolled_back" },
      { status: "rolled_back", reason: "   " },
    ];
    for (const body of invalidBodies) {
      const response = await patchStatus(release.id, body);
      assertError(response, 400, "VALIDATION_ERROR");
    }
    const noBody = await request(baseUrl, "PATCH", `/api/releases/${release.id}/status`);
    assertError(noBody, 400, "VALIDATION_ERROR");
    assert.deepEqual(await getRelease(release.id), release);

    const missing = await patchStatus("000000000000000000000000", {
      status: "deployed",
    });
    assertError(missing, 404, "RELEASE_NOT_FOUND");

    const missingInvalidBody = await patchStatus("000000000000000000000000", {
      status: "shipped",
    });
    assertError(missingInvalidBody, 400, "VALIDATION_ERROR");

    const malformed = await patchStatus("not-an-object-id", { status: "deployed" });
    assertError(malformed, 400, "INVALID_ID");
  });
});

describe("concurrency and atomic writes", () => {
  test("concurrent verification and final required check completion never verify with a pending check", async () => {
    const rounds = 24;
    let verifiedOutcomes = 0;
    let rejectedOutcomes = 0;

    for (let round = 0; round < rounds; round += 1) {
      const release = await createRelease(baseUrl, {
        service: `race-service-${round}`,
        version: `1.0.${round}`,
      });
      const deployed = await patchStatus(release.id, { status: "deployed" });
      assert.equal(deployed.status, 200);

      const smoke = getCheck(release, "Smoke test");
      const monitoring = getCheck(release, "Monitoring healthy");
      const smokeDone = await patchCheck(release.id, smoke.id, { completed: true });
      assert.equal(smokeDone.status, 200);

      const verifyCall = () =>
        patchStatus(release.id, { status: "verified", reason: "race verification" });
      const checkCall = () =>
        patchCheck(release.id, monitoring.id, { completed: true });

      let verifyResponse;
      let checkResponse;
      if (round % 2 === 0) {
        [verifyResponse, checkResponse] = await Promise.all([verifyCall(), checkCall()]);
      } else {
        [checkResponse, verifyResponse] = await Promise.all([checkCall(), verifyCall()]);
      }

      assert.equal(
        checkResponse.status,
        200,
        `round ${round}: the final required check should always succeed because verification cannot pass while it is pending`,
      );
      const finalRelease = await getRelease(release.id);
      assert.ok(
        finalRelease.checklist
          .filter((item) => item.required)
          .every((item) => item.completed),
      );

      if (verifyResponse.status === 200) {
        verifiedOutcomes += 1;
        assert.equal(verifyResponse.body.release.status, "verified");
        assert.equal(finalRelease.status, "verified");
        assert.deepEqual(
          finalRelease.timeline.map((event) => event.status),
          ["planned", "deployed", "verified"],
        );
        assert.ok(
          finalRelease.checklist
            .filter((item) => item.required)
            .every((item) => item.completed),
        );
      } else {
        rejectedOutcomes += 1;
        assertError(verifyResponse, 409, "INCOMPLETE_CHECKS");
        assert.equal(finalRelease.status, "deployed");
        assert.deepEqual(
          finalRelease.timeline.map((event) => event.status),
          ["planned", "deployed"],
        );
      }
    }

    assert.equal(verifiedOutcomes + rejectedOutcomes, rounds);
  });

  test("concurrent verification requests produce exactly one transition", async () => {
    const release = await createRelease(baseUrl, { service: "parallel-verifications" });
    await completeRequiredChecks(release.id);
    const deployed = await patchStatus(release.id, { status: "deployed" });
    assert.equal(deployed.status, 200);

    const responses = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        patchStatus(release.id, {
          status: "verified",
          reason: `verify-attempt-${index}`,
        }),
      ),
    );
    const successes = responses.filter((response) => response.status === 200);
    const conflicts = responses.filter((response) => response.status === 409);
    assert.equal(successes.length, 1);
    assert.equal(conflicts.length, 7);
    for (const conflict of conflicts) {
      assertError(conflict, 409, "INVALID_TRANSITION");
    }

    const finalRelease = await getRelease(release.id);
    assert.equal(finalRelease.status, "verified");
    assert.deepEqual(
      finalRelease.timeline.map((event) => event.status),
      ["planned", "deployed", "verified"],
    );
    assert.match(finalRelease.timeline[2].reason, /^verify-attempt-\d$/);
  });

  test("concurrent verification and rollback leave a consistent terminal release", async () => {
    const rounds = 10;
    for (let round = 0; round < rounds; round += 1) {
      const release = await createRelease(baseUrl, {
        service: `verify-rollback-race-${round}`,
      });
      await completeRequiredChecks(release.id);
      const deployed = await patchStatus(release.id, { status: "deployed" });
      assert.equal(deployed.status, 200);

      const [verifyResponse, rollbackResponse] = await Promise.all([
        patchStatus(release.id, { status: "verified", reason: "racing verify" }),
        patchStatus(release.id, {
          status: "rolled_back",
          reason: "racing rollback",
        }),
      ]);

      assert.equal(rollbackResponse.status, 200, rollbackResponse.text);
      const finalRelease = await getRelease(release.id);
      assert.equal(finalRelease.status, "rolled_back");
      const statuses = finalRelease.timeline.map((event) => event.status);
      assert.deepEqual(statuses.slice(0, 2), ["planned", "deployed"]);
      assert.equal(statuses.at(-1), "rolled_back");
      assert.equal(statuses.filter((status) => status === "rolled_back").length, 1);

      if (verifyResponse.status === 200) {
        assert.deepEqual(statuses, ["planned", "deployed", "verified", "rolled_back"]);
      } else {
        assertError(verifyResponse, 409, "INVALID_TRANSITION");
        assert.deepEqual(statuses, ["planned", "deployed", "rolled_back"]);
      }
    }
  });
});

describe("failed database writes", () => {
  test("return 500 with the error shape, leave MongoDB unchanged and can be retried", async () => {
    const flaky = createFlakyCollection(releases);
    const flakyServer = await listen(
      createApp({
        releases: flaky.collection,
        corsOrigins: [TEST_CORS_ORIGIN],
        logger: { error() {} },
      }),
    );

    try {
      // Failed create: nothing is inserted and the retry succeeds.
      flaky.failNext("insertOne");
      const failedCreate = await request(flakyServer.baseUrl, "POST", "/api/releases", {
        body: releasePayload({ service: "recovered-service" }),
      });
      assertError(failedCreate, 500, "INTERNAL_ERROR");
      assert.doesNotMatch(failedCreate.text, /Simulated|insertOne|stack/i);
      assert.equal(await releases.countDocuments(), 0);

      const created = await request(flakyServer.baseUrl, "POST", "/api/releases", {
        body: releasePayload({ service: "recovered-service" }),
      });
      assert.equal(created.status, 201);
      const release = created.body.release;

      // Failed checklist write: state is unchanged and the retry persists.
      const smoke = getCheck(release, "Smoke test");
      const checklistPath = `/api/releases/${release.id}/checklist/${smoke.id}`;
      flaky.failNext("findOneAndUpdate");
      const failedCheck = await request(flakyServer.baseUrl, "PATCH", checklistPath, {
        body: { completed: true },
      });
      assertError(failedCheck, 500, "INTERNAL_ERROR");
      let current = await getRelease(release.id);
      assert.equal(getCheck(current, "Smoke test").completed, false);
      assert.equal(current.updatedAt, release.updatedAt);

      const retriedCheck = await request(flakyServer.baseUrl, "PATCH", checklistPath, {
        body: { completed: true },
      });
      assert.equal(retriedCheck.status, 200);
      assert.equal(getCheck(retriedCheck.body.release, "Smoke test").completed, true);

      // Failed status write: status and timeline are unchanged and the retry persists.
      const monitoring = getCheck(retriedCheck.body.release, "Monitoring healthy");
      const monitoringPath = `/api/releases/${release.id}/checklist/${monitoring.id}`;
      const monitoringDone = await request(flakyServer.baseUrl, "PATCH", monitoringPath, {
        body: { completed: true },
      });
      assert.equal(monitoringDone.status, 200);

      const statusPath = `/api/releases/${release.id}/status`;
      const deployed = await request(flakyServer.baseUrl, "PATCH", statusPath, {
        body: { status: "deployed", reason: "Deployed before the failure." },
      });
      assert.equal(deployed.status, 200);
      const beforeFailedStatus = deployed.body.release;

      flaky.failNext("findOneAndUpdate");
      const failedStatus = await request(flakyServer.baseUrl, "PATCH", statusPath, {
        body: { status: "verified", reason: "should not persist" },
      });
      assertError(failedStatus, 500, "INTERNAL_ERROR");
      current = await getRelease(release.id);
      assert.deepEqual(current, beforeFailedStatus);

      const retriedStatus = await request(flakyServer.baseUrl, "PATCH", statusPath, {
        body: { status: "verified", reason: "retried after failure" },
      });
      assert.equal(retriedStatus.status, 200);
      assert.equal(retriedStatus.body.release.status, "verified");
      assert.deepEqual(
        retriedStatus.body.release.timeline.map((event) => event.status),
        ["planned", "deployed", "verified"],
      );
      assert.equal(
        retriedStatus.body.release.timeline.at(-1).reason,
        "retried after failure",
      );
      assert.deepEqual(await getRelease(release.id), retriedStatus.body.release);
    } finally {
      await flakyServer.close();
    }
  });
});

describe("persistence and seed data", () => {
  test("release changes survive closing and reopening the app against MongoDB", async () => {
    const created = await createRelease(baseUrl, {
      service: "persisted-service",
      version: "9.9.9",
      environment: "staging",
      prUrl: "https://github.com/acme/persisted/pull/99",
      notes: "Durable notes.",
    });
    await completeRequiredChecks(created.id);
    const deployed = await patchStatus(created.id, {
      status: "deployed",
      reason: "deployed before restart",
    });
    assert.equal(deployed.status, 200);
    const verified = await patchStatus(created.id, {
      status: "verified",
      reason: "verified before restart",
    });
    assert.equal(verified.status, 200);

    const raw = await releases.findOne({ _id: new ObjectId(created.id) });
    assert.ok(raw);
    assert.ok(raw._id instanceof ObjectId);
    assert.ok(raw.createdAt instanceof Date);
    assert.ok(raw.updatedAt instanceof Date);
    assert.ok(raw.timeline.every((event) => event.createdAt instanceof Date));
    assert.equal("id" in raw, false);
    assert.equal(raw.status, "verified");
    assert.equal(raw.timeline.length, 3);

    const fresh = await connectToDatabase({ uri: env.uri });
    let secondServer;
    try {
      secondServer = await listen(
        createApp({
          releases: fresh.releases,
          corsOrigins: [TEST_CORS_ORIGIN],
          logger: { error() {} },
        }),
      );
      const response = await request(
        secondServer.baseUrl,
        "GET",
        `/api/releases/${created.id}`,
      );
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.release, verified.body.release);
      assertReleaseShape(response.body.release);

      const list = await request(
        secondServer.baseUrl,
        "GET",
        "/api/releases?status=verified&service=persisted",
      );
      assert.deepEqual(list.body.releases, [verified.body.release]);
    } finally {
      if (secondServer) {
        await secondServer.close();
      }
      await fresh.client.close();
    }
  });

  test("seed data follows transition rules, is idempotent and serves through the API", async () => {
    const seedTime = new Date("2026-06-15T12:00:00.000Z");
    const documents = buildSeedReleases(seedTime);
    assert.equal(documents.length, 5);

    for (const document of documents) {
      assert.ok(document._id instanceof ObjectId);
      assert.equal(document.status, document.timeline.at(-1).status);
      assert.equal(document.timeline[0].status, "planned");
      assert.equal(document.updatedAt.getTime(), document.timeline.at(-1).createdAt.getTime());
      const statuses = document.timeline.map((event) => event.status);
      for (let index = 1; index < statuses.length; index += 1) {
        assert.ok(
          ALLOWED_TRANSITIONS[statuses[index - 1]].includes(statuses[index]),
          `Unexpected seed transition ${statuses[index - 1]} -> ${statuses[index]}`,
        );
      }
      const required = document.checklist.filter((item) => item.required);
      assert.deepEqual(
        document.checklist.map((item) => item.label),
        DEFAULT_CHECKS.map((check) => check.label),
      );
      if (statuses.includes("verified")) {
        assert.ok(required.every((item) => item.completed));
      }
      if (statuses.includes("rolled_back")) {
        assert.ok(document.timeline.at(-1).reason.length > 0);
      }
    }

    await seedReleases(releases, seedTime);
    assert.equal(await releases.countDocuments(), 5);

    const list = await request(baseUrl, "GET", "/api/releases");
    assert.equal(list.status, 200);
    const seeded = list.body.releases;
    assert.equal(seeded.length, 5);
    seeded.forEach(assertReleaseShape);
    assert.deepEqual(new Set(seeded.map((release) => release.status)), new Set(STATUSES));
    assert.deepEqual(
      new Set(seeded.map((release) => release.environment)),
      new Set(ENVIRONMENTS),
    );

    const timestamps = seeded.map((release) => Date.parse(release.createdAt));
    assert.deepEqual(timestamps, [...timestamps].sort((a, b) => b - a));
    for (const release of seeded) {
      assert.equal(release.timeline[0].status, "planned");
      assert.equal(release.timeline[0].createdAt, release.createdAt);
      assert.equal(release.timeline.at(-1).status, release.status);
      assert.equal(release.timeline.at(-1).createdAt, release.updatedAt);
      if (release.status === "verified") {
        assert.ok(
          release.checklist
            .filter((item) => item.required)
            .every((item) => item.completed),
        );
      }
      if (release.status === "rolled_back") {
        assert.ok(release.timeline.at(-1).reason.length > 0);
      }
    }

    const production = await request(
      baseUrl,
      "GET",
      "/api/releases?environment=production",
    );
    assert.equal(production.body.releases.length, 2);

    const rolledBack = await request(baseUrl, "GET", "/api/releases?status=rolled_back");
    assert.equal(rolledBack.body.releases.length, 1);
    assert.ok(rolledBack.body.releases[0].timeline.at(-1).reason.length > 0);

    const originalIds = seeded.map((release) => release.id);
    await seedReleases(releases, new Date("2026-06-16T12:00:00.000Z"));
    assert.equal(await releases.countDocuments(), 5);
    const reseeded = await request(baseUrl, "GET", "/api/releases");
    assert.deepEqual(
      new Set(reseeded.body.releases.map((release) => release.id)),
      new Set(originalIds),
    );

    const custom = await createRelease(baseUrl, { service: "custom-service" });
    await seedReleases(releases, seedTime);
    assert.equal(await releases.countDocuments(), 6);
    assert.deepEqual(await getRelease(custom.id), custom);
  });
});
