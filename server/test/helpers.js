import { once } from "node:events";
import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { createApp } from "../src/app.js";
import { config } from "../src/config.js";
import { RELEASES_COLLECTION } from "../src/db.js";

export const TEST_CORS_ORIGIN = "http://localhost:5173";

export function releasePayload(overrides = {}) {
  return {
    service: "payments-api",
    version: "1.0.0",
    environment: "production",
    owner: "Ada Lovelace",
    ...overrides,
  };
}

export async function listen(app) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    baseUrl,
    async close() {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections?.();
      });
    },
  };
}

/**
 * Starts a real MongoDB (in-memory by default, or MONGODB_URI_TEST when set),
 * connects the app to its releases collection, and serves the API on a random port.
 */
export async function startTestEnvironment() {
  let memoryServer = null;
  let uri = config.testMongodbUri;

  if (!uri) {
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri();
  }

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  const db = client.db();
  const releases = db.collection(RELEASES_COLLECTION);
  // The test database is dedicated and disposable.
  await releases.deleteMany({});

  const app = createApp({
    releases,
    corsOrigins: [TEST_CORS_ORIGIN],
    logger: { error() {} },
  });
  const running = await listen(app);

  return {
    baseUrl: running.baseUrl,
    uri,
    client,
    db,
    releases,
    async reset() {
      await releases.deleteMany({});
    },
    async close() {
      await running.close();
      await releases.deleteMany({}).catch(() => {});
      await client.close();
      if (memoryServer) {
        await memoryServer.stop();
      }
    },
  };
}

export async function request(baseUrl, method, path, options = {}) {
  const { body, rawBody, headers = {} } = options;
  const requestHeaders = { ...headers };
  const init = { method, headers: requestHeaders };

  setHeaderIfMissing(requestHeaders, "Accept", "application/json");

  if (rawBody !== undefined) {
    init.body = rawBody;
    setHeaderIfMissing(requestHeaders, "Content-Type", "application/json");
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    setHeaderIfMissing(requestHeaders, "Content-Type", "application/json");
  }

  const response = await fetch(`${baseUrl}${path}`, init);
  const text = await response.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return { status: response.status, headers: response.headers, body: json, text };
}

function setHeaderIfMissing(headers, name, value) {
  if (!Object.keys(headers).some((key) => key.toLowerCase() === name.toLowerCase())) {
    headers[name] = value;
  }
}

export async function createRelease(baseUrl, overrides = {}) {
  const response = await request(baseUrl, "POST", "/api/releases", {
    body: releasePayload(overrides),
  });
  if (response.status !== 201) {
    throw new Error(
      `Expected 201 creating release, got ${response.status}: ${response.text}`,
    );
  }
  return response.body.release;
}

export function getCheck(release, label) {
  const check = release.checklist.find((item) => item.label === label);
  if (!check) {
    throw new Error(`Checklist item not found: ${label}`);
  }
  return check;
}

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

