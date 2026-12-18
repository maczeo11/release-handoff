# Release Handoff

Release Handoff is a deployment handoff log for small engineering teams. Record a release, track required verification checks, hand work to the next engineer, and preserve its status history. The server enforces the verification gate so a release cannot become verified while required checks are incomplete.

## Features

- Release dashboard with filters for service, environment and status.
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

![Release dashboard showing a verified release, required checks and status history](docs/release-dashboard.png)

## Known limitations

This assessment version is designed for a single team operating a trusted local demo. Authentication, access control, live deployment integrations and automatic cloud monitoring are outside the project scope.

## AI development experience

Code0 review is pending. Actual activities, verification results and changes will be recorded here after using the extension.

Planned review: feature trace for verification, atomic MongoDB persistence, failed checklist save recovery, and rollback validation.

