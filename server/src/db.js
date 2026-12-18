import { MongoClient } from "mongodb";
import { config } from "./config.js";

export const RELEASES_COLLECTION = "releases";

export async function connectToDatabase({ uri = config.mongodbUri, dbName } = {}) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
    const db = dbName ? client.db(dbName) : client.db();
    const releases = db.collection(RELEASES_COLLECTION);
    await releases.createIndex(
      { createdAt: -1 },
      { name: "releases_created_at_desc" },
    );
    return { client, db, releases };
  } catch (error) {
    await client.close().catch(() => {});
    throw error;
  }
}
