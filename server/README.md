# Release Handoff — Server

Express + MongoDB API for recording releases, their verification checklists and
status handoffs. See [../CONTRACT.md](../CONTRACT.md) for the shared contract.

## Requirements

- Node.js 20.19 or newer
- MongoDB (local or remote) for running the server; tests can use
  `mongodb-memory-server-core` instead

## Setup

```bash
cd server
npm install
cp .env.example .env   # optional; defaults work for local MongoDB on 27017
npm run seed           # inserts/updates five demo releases
npm run dev            # http://localhost:4000
```

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start the API with Node's watch mode (`PORT` default `4000`). |
| `npm start` | Start the API once. |
| `npm run seed` | Idempotently upsert five demo releases with fixed IDs. Other releases are left untouched. |
| `npm test` | Run the integration tests against real MongoDB. |

## Environment

Values are read from the process environment and then `server/.env` (see
`.env.example`).

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `4000` | HTTP port. |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/release_handoff` | Runtime database. |
| `CORS_ORIGIN` | `http://localhost:5173` | Comma-separated allowed origins, or `*`. |
| `MONGODB_URI_TEST` | unset | Optional dedicated database for tests. When unset, tests start `mongodb-memory-server-core`. |

## API summary

All request bodies are JSON. Errors always have the shape
`{ "error": { "message": "...", "code": "..." } }`.

| Route | Notes |
| --- | --- |
| `GET /api/health` | `200 { status: "ok" }` |
| `GET /api/releases` | `200 { releases }`, newest first. Optional filters: `service` (case-insensitive substring), `environment`, `status` (exact). |
| `POST /api/releases` | `201 { release }` from `{ service, version, environment, owner, prUrl?, notes? }`. Server always assigns `planned` status, default checklist and initial timeline event. |
| `GET /api/releases/:id` | `200 { release }` |
| `PATCH /api/releases/:id/checklist/:checkId` | `200 { release }` from `{ completed: boolean }`. Only allowed while `planned` or `deployed`. |
| `PATCH /api/releases/:id/status` | `200 { release }` from `{ status, reason? }`. |

### Status rules

- `planned -> deployed`
- `deployed -> verified | rolled_back`
- `verified -> rolled_back`
- `rolled_back` is terminal; no-op changes are rejected.
- Rolling back requires a non-empty `reason`.
- Verification requires every `required` checklist item to be completed,
  checked by the database query itself — never only by a prior read.

### Error codes

| Status | Codes | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR`, `INVALID_JSON`, `INVALID_REQUEST`, `INVALID_ID` | Malformed JSON, invalid/missing fields, bad query filters, invalid ObjectId. |
| 404 | `RELEASE_NOT_FOUND`, `CHECK_NOT_FOUND`, `NOT_FOUND` | Missing release, missing checklist item, unknown route. |
| 409 | `INVALID_TRANSITION`, `INCOMPLETE_CHECKS`, `CHECKLIST_LOCKED`, `CONFLICT` | Disallowed/no-op transition, pending required checks, checklist edit after verification/rollback, lost race. |
| 500 | `INTERNAL_ERROR` | Unexpected database/server error. Details are logged, not returned. |

## Concurrency and atomicity

Each checklist or status change is a single `findOneAndUpdate` with a filter
that encodes the allowed current state:

- Checklist edits match `status in [planned, deployed]` and the checklist item
  id. A verification that commits first makes later checklist edits fail with
  `409 CHECKLIST_LOCKED`.
- Verification (`deployed -> verified`) matches `status: "deployed"` **and**
  `checklist` has no `{ required: true, completed: false }` element. The status
  change and timeline event are written together, so verification can never
  slip past a pending required check.
- Rollback matches `status in [deployed, verified]`; repeated transitions match
  nothing and are reported as `409`.
- If a verification fails its conditional write because the last required check
  was completed at the same moment, the service re-reads and retries the same
  atomic update once. All attempts remain conditional.

## Tests

```bash
cd server
npm test
```

Tests exercise the real HTTP API and a real MongoDB. By default they start
`mongodb-memory-server-core` (the first run downloads a MongoDB binary). To use a
local MongoDB instead, set a **dedicated test database** URI:

```bash
MONGODB_URI_TEST=mongodb://127.0.0.1:27017/release_handoff_test npm test
```

or put `MONGODB_URI_TEST=...` in `server/.env`. The tests clear the releases
collection of the selected database before each test and at teardown, so do not
point `MONGODB_URI_TEST` at development or production data.

Coverage includes route behaviour, validation and error shapes, persistence via
a fresh connection, checklist locking, all status transitions, seed
idempotency, injected database write failures, and concurrent
verification/check and verification/rollback requests.

