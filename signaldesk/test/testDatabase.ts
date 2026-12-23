import { MongoClient } from "mongodb";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { createIndexes, incidents } from "../src/database.js";

/**
 * Connects a test file to its own database in the Atlas Local container, whose incidents are removed before each test.
 * Test files run at the same time, so each one needs a different name.
 */
export function useTestDatabase(name: string) {
  const mongo = new MongoClient(
    process.env.MONGODB_TEST_URI || "mongodb://127.0.0.1:27018/?directConnection=true",
    { serverSelectionTimeoutMS: 3000 },
  );
  const db = mongo.db(`signaldesk_test_${name}`);

  beforeAll(async () => {
    await db.dropDatabase();
    await createIndexes(db);
  });
  beforeEach(async () => {
    await incidents(db).deleteMany({});
  });
  afterAll(async () => {
    await db.dropDatabase();
    await mongo.close();
  });

  return db;
}
