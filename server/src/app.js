import cors from "cors";
import express from "express";
import { config } from "./config.js";
import { ApiError } from "./errors.js";
import { createReleaseService } from "./releaseService.js";

function buildCorsOptions(allowedOrigins) {
  const origins = new Set(allowedOrigins);
  return {
    origin(origin, callback) {
      // Requests without an Origin header (curl, server-to-server) are allowed.
      if (!origin || origins.has("*") || origins.has(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
  };
}

function errorBody(code, message) {
  return { error: { message, code } };
}

export function createApp({
  releases,
  corsOrigins = config.corsOrigins,
  logger = console,
} = {}) {
  if (!releases) {
    throw new Error("createApp requires a MongoDB releases collection.");
  }

  const app = express();
  const service = createReleaseService(releases);

  app.disable("x-powered-by");
  app.use(cors(buildCorsOptions(corsOrigins)));
  app.use(express.json({ limit: "100kb" }));

  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/releases", async (req, res) => {
    const releasesList = await service.listReleases(req.query);
    res.json({ releases: releasesList });
  });

  app.post("/api/releases", async (req, res) => {
    const release = await service.createRelease(req.body);
    res.status(201).json({ release });
  });

  app.get("/api/releases/:id", async (req, res) => {
    const release = await service.getRelease(req.params.id);
    res.json({ release });
  });

  app.patch("/api/releases/:id/checklist/:checkId", async (req, res) => {
    const release = await service.updateChecklistItem(
      req.params.id,
      req.params.checkId,
      req.body,
    );
    res.json({ release });
  });

  app.patch("/api/releases/:id/status", async (req, res) => {
    const release = await service.updateStatus(req.params.id, req.body);
    res.json({ release });
  });

  app.use((req, res) => {
    res.status(404).json(errorBody("NOT_FOUND", "Route not found."));
  });

  app.use((err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    if (err instanceof ApiError) {
      return res.status(err.status).json(errorBody(err.code, err.message));
    }
    if (err?.type === "entity.parse.failed") {
      return res
        .status(400)
        .json(errorBody("INVALID_JSON", "Request body contains malformed JSON."));
    }
    if (err?.type === "entity.too.large") {
      return res
        .status(400)
        .json(errorBody("VALIDATION_ERROR", "Request body is too large."));
    }
    if (err?.status === 400 || err?.status === 415) {
      return res
        .status(400)
        .json(
          errorBody(
            "INVALID_REQUEST",
            "Request body could not be read. Send JSON with Content-Type: application/json.",
          ),
        );
    }
    logger.error("Unexpected API error:", err);
    return res
      .status(500)
      .json(errorBody("INTERNAL_ERROR", "An unexpected error occurred."));
  });

  return app;
}
