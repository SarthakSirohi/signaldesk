import { describe, expect, it } from "vitest";
import { createIndexes, type Incident, incidents } from "../src/database.js";
import { useTestDatabase } from "./testDatabase.js";

const db = useTestDatabase("indexes");

function incident(fields: Pick<Incident, "fingerprint" | "isOpen">): Incident {
  const now = new Date();
  return {
    ...fields,
    status: "NEW",
    source: "web-1",
    text: "Disk full",
    count: 1,
    firstSeenAt: now,
    lastSeenAt: now,
    tries: 0,
  };
}

describe("incident indexes", () => {
  it("allows only one open incident per fingerprint", async () => {
    await incidents(db).insertOne(incident({ fingerprint: "a", isOpen: true }));

    await expect(incidents(db).insertOne(incident({ fingerprint: "a", isOpen: true }))).rejects.toThrow(
      /duplicate key/,
    );
  });

  it("allows open incidents with different fingerprints", async () => {
    await incidents(db).insertOne(incident({ fingerprint: "a", isOpen: true }));
    await incidents(db).insertOne(incident({ fingerprint: "b", isOpen: true }));

    expect(await incidents(db).countDocuments()).toBe(2);
  });

  it("allows a new open incident beside closed ones with the same fingerprint", async () => {
    await incidents(db).insertOne(incident({ fingerprint: "a", isOpen: false }));
    await incidents(db).insertOne(incident({ fingerprint: "a", isOpen: false }));
    await incidents(db).insertOne(incident({ fingerprint: "a", isOpen: true }));

    expect(await incidents(db).countDocuments()).toBe(3);
  });

  it("can be created again without an error", async () => {
    await expect(createIndexes(db)).resolves.toBeUndefined();
  });
});
