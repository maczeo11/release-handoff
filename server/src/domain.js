import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { badRequest } from "./errors.js";

export const ENVIRONMENTS = Object.freeze(["development", "staging", "production"]);
export const STATUSES = Object.freeze(["planned", "deployed", "verified", "rolled_back"]);
export const EDITABLE_CHECKLIST_STATUSES = Object.freeze(["planned", "deployed"]);

export const ALLOWED_TRANSITIONS = Object.freeze({
  planned: Object.freeze(["deployed"]),
  deployed: Object.freeze(["verified", "rolled_back"]),
  verified: Object.freeze(["rolled_back"]),
  rolled_back: Object.freeze([]),
});

export const DEFAULT_CHECKS = Object.freeze([
  Object.freeze({ label: "Smoke test", required: true }),
  Object.freeze({ label: "Monitoring healthy", required: true }),
  Object.freeze({ label: "Handoff communicated", required: false }),
]);

export const LIMITS = Object.freeze({
  service: 200,
  version: 100,
  owner: 200,
  prUrl: 2048,
  notes: 10000,
  reason: 2000,
});

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireText(body, field, maxLength) {
  if (typeof body[field] !== "string") {
    throw badRequest(`${field} is required and must be a string.`);
  }
  const text = body[field].trim();
  if (!text) {
    throw badRequest(`${field} is required and cannot be blank.`);
  }
  if (text.length > maxLength) {
    throw badRequest(`${field} must be at most ${maxLength} characters.`);
  }
  return text;
}

function parseEnvironment(value) {
  const allowed = ENVIRONMENTS.join(", ");
  if (typeof value !== "string") {
    throw badRequest(`environment is required and must be one of: ${allowed}.`);
  }
  const environment = value.trim();
  if (!ENVIRONMENTS.includes(environment)) {
    throw badRequest(`environment must be one of: ${allowed}.`);
  }
  return environment;
}

function parseOptionalText(value, field, maxLength) {
  if (value === undefined || value === null) {
    return "";
  }
  if (typeof value !== "string") {
    throw badRequest(`${field} must be a string.`);
  }
  const text = value.trim();
  if (text.length > maxLength) {
    throw badRequest(`${field} must be at most ${maxLength} characters.`);
  }
  return text;
}

function parsePrUrl(value) {
  if (value === undefined || value === null) {
    return "";
  }
  if (typeof value !== "string") {
    throw badRequest("prUrl must be a string.");
  }
  const prUrl = value.trim();
  if (prUrl === "") {
    return "";
  }
  if (prUrl.length > LIMITS.prUrl) {
    throw badRequest(`prUrl must be at most ${LIMITS.prUrl} characters.`);
  }
  let parsed;
  try {
    parsed = new URL(prUrl);
  } catch {
    throw badRequest("prUrl must be a valid HTTPS URL or an empty string.");
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) {
    throw badRequest("prUrl must be a valid HTTPS URL or an empty string.");
  }
  return prUrl;
}

export function parseCreateRelease(body) {
  if (!isRecord(body)) {
    throw badRequest("Request body must be a JSON object.");
  }
  return {
    service: requireText(body, "service", LIMITS.service),
    version: requireText(body, "version", LIMITS.version),
    environment: parseEnvironment(body.environment),
    owner: requireText(body, "owner", LIMITS.owner),
    prUrl: parsePrUrl(body.prUrl),
    notes: parseOptionalText(body.notes, "notes", LIMITS.notes),
  };
}

export function parseChecklistUpdate(body) {
  if (!isRecord(body)) {
    throw badRequest("Request body must be a JSON object.");
  }
  if (typeof body.completed !== "boolean") {
    throw badRequest("completed is required and must be a boolean.");
  }
  return { completed: body.completed };
}

export function parseStatusUpdate(body) {
  if (!isRecord(body)) {
    throw badRequest("Request body must be a JSON object.");
  }
  if (typeof body.status !== "string" || !STATUSES.includes(body.status.trim())) {
    throw badRequest(`status is required and must be one of: ${STATUSES.join(", ")}.`);
  }
  const status = body.status.trim();

  let reason = "";
  if (body.reason !== undefined && body.reason !== null) {
    if (typeof body.reason !== "string") {
      throw badRequest("reason must be a string.");
    }
    reason = body.reason.trim();
    if (reason.length > LIMITS.reason) {
      throw badRequest(`reason must be at most ${LIMITS.reason} characters.`);
    }
  }

  if (status === "rolled_back" && !reason) {
    throw badRequest("A reason is required when rolling back a release.");
  }
  return { status, reason };
}

function singleQueryValue(query, name) {
  const raw = query[name];
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== "string") {
    throw badRequest(`${name} must be provided once as a string.`);
  }
  const value = raw.trim();
  return value === "" ? undefined : value;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function parseListFilters(query) {
  const source = isRecord(query) ? query : {};
  const service = singleQueryValue(source, "service");
  const environment = singleQueryValue(source, "environment");
  const status = singleQueryValue(source, "status");

  if (environment !== undefined && !ENVIRONMENTS.includes(environment)) {
    throw badRequest(`environment filter must be one of: ${ENVIRONMENTS.join(", ")}.`);
  }
  if (status !== undefined && !STATUSES.includes(status)) {
    throw badRequest(`status filter must be one of: ${STATUSES.join(", ")}.`);
  }
  if (service !== undefined && service.length > LIMITS.service) {
    throw badRequest(`service filter must be at most ${LIMITS.service} characters.`);
  }

  const filter = {};
  if (service !== undefined) {
    filter.service = { $regex: escapeRegex(service), $options: "i" };
  }
  if (environment !== undefined) {
    filter.environment = environment;
  }
  if (status !== undefined) {
    filter.status = status;
  }
  return filter;
}

export function parseObjectId(value) {
  if (typeof value !== "string" || !OBJECT_ID_PATTERN.test(value)) {
    throw badRequest("Release id must be a valid 24-character hex ObjectId.", "INVALID_ID");
  }
  return new ObjectId(value);
}

export function createDefaultChecklist() {
  return DEFAULT_CHECKS.map(({ label, required }) => ({
    id: randomUUID(),
    label,
    required,
    completed: false,
  }));
}

export function buildNewRelease(input, now = new Date()) {
  return {
    service: input.service,
    version: input.version,
    environment: input.environment,
    owner: input.owner,
    prUrl: input.prUrl,
    notes: input.notes,
    status: "planned",
    checklist: createDefaultChecklist(),
    timeline: [{ id: randomUUID(), status: "planned", reason: "", createdAt: now }],
    createdAt: now,
    updatedAt: now,
  };
}

export function requiredIncomplete(release) {
  return release.checklist.filter((item) => item.required && !item.completed);
}

function toIso(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Stored datetime is invalid: ${String(value)}`);
  }
  return date.toISOString();
}

export function toRelease(document) {
  return {
    id: document._id.toHexString(),
    service: document.service,
    version: document.version,
    environment: document.environment,
    owner: document.owner,
    prUrl: document.prUrl ?? "",
    notes: document.notes ?? "",
    status: document.status,
    checklist: document.checklist.map((item) => ({
      id: item.id,
      label: item.label,
      required: item.required,
      completed: item.completed,
    })),
    timeline: document.timeline.map((event) => ({
      id: event.id,
      status: event.status,
      reason: event.reason ?? "",
      createdAt: toIso(event.createdAt),
    })),
    createdAt: toIso(document.createdAt),
    updatedAt: toIso(document.updatedAt),
  };
}
