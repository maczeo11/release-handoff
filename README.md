# Release Handoff

Release Handoff is a deployment handoff log for small engineering teams. Record a release, track required verification checks, hand work to the next engineer, and preserve its status history. The server enforces the verification gate so a release cannot become verified while required checks are incomplete.

## Features

- Filter the release list by status, service or environment. Press Ctrl+K or Cmd+K to search and use ↑ and ↓ to move between releases.
- Inspect lifecycle steps, required checks, handoff notes and activity together. On mobile, tap a release to see the details.
- New release form with ownership, version, PR link and handoff notes.
- Checklist and release history persisted in MongoDB.
- Planned, deployed, verified and rolled back states, with validation at the API boundary.
- Rollback reasons and clear feedback when saving or changing status fails.

## Stack and architecture

React/Vite in `client/`, Express and Node.js in `server/`, MongoDB for release persistence. The client uses JSON REST endpoints and the API owns validation, state transitions and database operations. See [API contract](CONTRACT.md).

## Local setup

Prerequisites: Node.js 22 or newer, npm, and MongoDB (local instance or your own Atlas connection URI).

1. In one terminal, enter `server/`, run `npm ci`, copy `.env.example` to `.env` and configure `MONGODB_URI` if necessary.
2. Run `npm run seed` for five fictional demo records, then `npm run dev` (API on port 4000).
3. In another terminal, enter `client/`, run `npm ci` and `npm run dev` (web app on port 5173).
4. From `server/`, run `npm test`. From `client/`, run `npm run build`.

## Demo flow

Create a staging release, deploy it, try to verify it with a required check pending, complete the checks and verify it. Reload the release to see its saved status and history. Roll back with a reason and reload again.

## Testing and demonstration

The API integration suite exercises a real MongoDB database, including invalid inputs, verification rules, concurrent transitions, simulated database failure, seed behavior and persistence. All 27 tests passed on the local validation run. The first test run may download a MongoDB Community server binary; see [server setup](server/README.md) for details.

A browser smoke test also passed the create, deploy, blocked verification, failed checklist save, verification, reload and rollback workflows.

The desktop view shows a production release ready for verification. The mobile view shows why a staging release was rolled back.

![Release list and verification checklist for payments-api](docs/release-dashboard.png)

<details>
<summary>Mobile rollback history</summary>

<img src="docs/release-mobile.png" alt="Mobile release details and rollback history for notifications-worker" width="360">

</details>

## Known limitations

This assessment version is designed for a single team operating a trusted local demo. Authentication, access control, live deployment integrations and automatic cloud monitoring are outside the project scope.

## AI development experience

I used the Code0 VS Code extension (v2.3.5) during the integrated application review. In a single Code0 Chat conversation, I investigated the release verification feature across React, Express and MongoDB. The review covered the four development activities below.

The source references were checked independently against the implementation, and the automated API integration tests and browser smoke test were rerun against a real MongoDB instance after the review.

| Development activity | How Code0 helped | Independent verification | Final outcome |
| --- | --- | --- | --- |
| Application understanding | Traced the verification action from `ReleaseDetail.jsx` through `App.jsx` and `api/releases.js` to the Express status endpoint and service. Identified the pending-check banner and disabled Verify button. | Followed the referenced functions in the source and exercised creation, deployment and blocked verification in the browser. | Confirmed the end-to-end workflow and UI feedback. |
| API validation and error handling | Examined `requiredIncomplete` in `domain.js` and the failure inspection in `releaseService.js`. Explained the HTTP 409 `INCOMPLETE_CHECKS` response and distinction between required and optional checks. | Sent a direct API verification request with required checks pending, then checked the case where required checks were completed and the optional check remained open. | Confirmed that invalid verification cannot persist and that the error identifies pending required checks. |
| MongoDB atomicity and concurrency | Reviewed `transitionFilter`, the `$not`/`$elemMatch` checklist condition, the atomic `$set`/`$push` status and timeline update, and the bounded retry after a concurrent check completion. | Reran the race tests for verification versus the final required check, and for eight simultaneous verification requests. | Confirmed the required-check invariant and exactly one verification event under concurrent requests. |
| Audit test coverage and release lifecycle | Located the verification, checklist-locking and seeded-release invariant tests in `server/test/api.test.js`. Highlighted that a verified release's checklist is locked, consistent with the lifecycle design. | Reran tests for checklist edits after verification and rollback, seeded data invariants, terminal rollback, and persistence after reopening the application. | Confirmed the lifecycle rules and seed behavior. The existing design was retained. |

All 27 API tests passed, and the browser workflow passed creation, deployment, failed checklist-save handling, verification, reload, and rollback. Code0's review helped locate and explain the implementation and relevant tests. Its findings were validated using the actual source and test results.
