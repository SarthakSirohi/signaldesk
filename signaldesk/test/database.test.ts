import { MongoClient } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createIndexes, incidents } from "../src/database.js";

// Always a separate test database in the Atlas Local container.
const testUri =
  process.env.MONGODB_TEST_URI ||
  "mongodb://127.0.0.1:27018/signaldesk_test?directConnection=true";
const mongo = new MongoClient(testUri, { serverSelectionTimeoutMS: 3000 });
const db = mongo.db();

describe("incident indexes", () => {
  beforeAll(async () => {
    await db.dropDatabase();
    await createIndexes(db);
  });
  beforeEach(async () => {
    await incidents(db).deleteMany({});
  });
  afterAll(async () => {
    await mongo.close();
  });

  it("allows only one open incident per fingerprint", async () => {
    await incidents(db).insertOne({ fingerprint: "a", isOpen: true });

    await expect(incidents(db).insertOne({ fingerprint: "a", isOpen: true })).rejects.toThrow(
      /duplicate key/,
    );
  });

  it("allows open incidents with different fingerprints", async () => {
    await incidents(db).insertOne({ fingerprint: "a", isOpen: true });
    await incidents(db).insertOne({ fingerprint: "b", isOpen: true });

    expect(await incidents(db).countDocuments()).toBe(2);
  });

  it("allows a new open incident beside closed ones with the same fingerprint", async () => {
    await incidents(db).insertOne({ fingerprint: "a", isOpen: false });
    await incidents(db).insertOne({ fingerprint: "a", isOpen: false });
    await incidents(db).insertOne({ fingerprint: "a", isOpen: true });

    expect(await incidents(db).countDocuments()).toBe(3);
  });

  it("can be created again without an error", async () => {
    await expect(createIndexes(db)).resolves.toBeUndefined();
  });
});
