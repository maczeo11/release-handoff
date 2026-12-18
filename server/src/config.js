import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envFile = path.join(serverRoot, ".env");

// Load server/.env when present. Real environment variables take precedence.
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

export const DEFAULT_PORT = 4000;
export const DEFAULT_MONGODB_URI = "mongodb://127.0.0.1:27017/release_handoff";
export const DEFAULT_CORS_ORIGIN = "http://localhost:5173";

function parsePort(value) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return DEFAULT_PORT;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT "${value}". Expected an integer between 1 and 65535.`);
  }
  return port;
}

export function parseCorsOrigins(value) {
  const raw = String(value ?? "").trim() || DEFAULT_CORS_ORIGIN;
  return raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => (origin === "*" ? "*" : origin.replace(/\/+$/, "")));
}

const port = parsePort(process.env.PORT);
const mongodbUri = (process.env.MONGODB_URI ?? "").trim() || DEFAULT_MONGODB_URI;
const corsOrigins = parseCorsOrigins(process.env.CORS_ORIGIN);
const testMongodbUri = (process.env.MONGODB_URI_TEST ?? "").trim() || null;

export const config = Object.freeze({
  port,
  mongodbUri,
  corsOrigins,
  testMongodbUri,
});
