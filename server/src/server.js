import { createApp } from "./app.js";
import { config } from "./config.js";
import { connectToDatabase } from "./db.js";

async function start() {
  const { client, releases } = await connectToDatabase();
  const app = createApp({ releases });
  const server = app.listen(config.port, () => {
    console.log(`Release Handoff API listening on http://localhost:${config.port}`);
  });

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received; shutting down.`);
    server.close(async () => {
      await client.close().catch(() => {});
      process.exit(0);
    });
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

start().catch((error) => {
  console.error(`Failed to start server: ${error.message}`);
  process.exit(1);
});
