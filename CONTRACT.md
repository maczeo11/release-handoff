# Release Handoff — API contract

A small team records deploys and their handoff. React (Vite) talks to Node/Express; MongoDB is the sole app persistence.

## Release representation

JSON release has `id` (Mongo ObjectId string), `service`, `version`, `environment` (development, staging, production), `owner`, `prUrl` (optional HTTPS URL or empty string), `notes` (optional handoff text), `status` (planned, deployed, verified, rolled_back), `checklist` (array of {id: string, label: string, required: boolean, completed: boolean}), `timeline` (array of {id: string, status: string, reason: string, createdAt: ISO datetime}), `createdAt`, `updatedAt`. New releases start planned. Default checks: Smoke test (required), Monitoring healthy (required), Handoff communicated (optional). Timeline starts with planned event. Lists return newest first.

## Routes

- GET /api/health -> 200 {status:"ok"}
- GET /api/releases -> 200 {releases:[release]}; optional exact query filters service, environment, status; service case-insensitive substring matching is acceptable.
- POST /api/releases -> 201 {release}; body {service,version,environment,owner,prUrl?,notes?}.
- GET /api/releases/:id -> 200 {release}
- PATCH /api/releases/:id/checklist/:checkId -> 200 {release}; body {completed:boolean}. Only planned/deployed checks editable.
- PATCH /api/releases/:id/status -> 200 {release}; body {status,reason?}. planned->deployed; deployed->verified or rolled_back; verified->rolled_back; rollback reason required. No no-op status changes. Verified requires every required check completed server-side. Terminal rolled_back cannot change.
- Errors use {error:{message:string,code:string}}. 400 malformed/invalid inputs; 404 missing release/check; 409 invalid transition/incomplete checks; 500 unexpected errors.

Backend: server folder, npm install, npm run dev, npm test, PORT=4000 default, MONGODB_URI env, local default mongodb://127.0.0.1:27017/release_handoff, seed script npm run seed. Make server tests use real MongoDB via mongodb-memory-server or clearly documented test URI, cover transitions, persistence, invalid requests, failed writes, and a concurrent verification/check update if feasible. Use atomic conditional status/checklist writes so verification never bypasses pending checks. CORS origin configurable, default localhost:5173.

Frontend: client folder; npm install, npm run dev and npm run build. Vite proxy /api to localhost:4000; production can use VITE_API_URL. React with clear accessible responsive UI, dashboard counts and filters, create form, release detail with checklist and status timeline. Ensure actual API interaction, loading, empty and error states. Backend is authority, recover on failed save and avoid duplicate submissions. Use seeded release data only from MongoDB. No auth or real cloud integration. Screenshots with demo will be added after integration.

Keep code lean, readable and interview-explainable. Use JavaScript (ES modules), no secrets, no paid services.
