import { connectToDatabase } from "./db.js";
import { seedReleases } from "./seedData.js";

async function main() {
  const { client, releases } = await connectToDatabase();
  try {
    const seeded = await seedReleases(releases);
    console.log(`Seeded ${seeded.length} demo releases (existing demo IDs replaced).`);
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error(`Failed to seed releases: ${error.message}`);
  process.exit(1);
});
