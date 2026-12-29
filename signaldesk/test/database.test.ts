import { describe, expect, it } from "vitest";
import { createIndexes, type Incident, incidents, listIncidents } from "../src/database.js";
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

describe("listIncidents", () => {
  const start = Date.parse("2026-12-23T10:00:00Z");
  const fingerprintsOf = async (options: Partial<Parameters<typeof listIncidents>[1]>) => {
    const page = await listIncidents(db, { limit: 2, offset: 0, ...options });
    return { found: page.incidents.map(({ fingerprint }) => fingerprint), total: page.total };
  };

  it("returns one page at a time, most recent first, with the total", async () => {
    await incidents(db).insertMany(
      ["a", "b", "c"].map((fingerprint, minute) => ({
        ...incident({ fingerprint, isOpen: true }),
        lastSeenAt: new Date(start + minute * 60_000),
      })),
    );

    expect(await fingerprintsOf({})).toEqual({ found: ["c", "b"], total: 3 });
    expect(await fingerprintsOf({ offset: 2 })).toEqual({ found: ["a"], total: 3 });
    expect(await fingerprintsOf({ offset: 4 })).toEqual({ found: [], total: 3 });
  });

  it("neither repeats nor skips incidents that were last seen at the same moment", async () => {
    const names = Array.from({ length: 6 }, (_, index) => String(index));
    const lastSeenAt = new Date(start);
    await incidents(db).insertMany(
      names.map((fingerprint) => ({ ...incident({ fingerprint, isOpen: true }), lastSeenAt })),
    );

    const pages = await Promise.all([0, 2, 4].map((offset) => fingerprintsOf({ offset })));

    expect(pages.flatMap(({ found }) => found).sort()).toEqual(names);
  });

  it("filters by status, and counts only what matches", async () => {
    await incidents(db).insertMany([
      incident({ fingerprint: "new", isOpen: true }),
      { ...incident({ fingerprint: "failed", isOpen: true }), status: "FAILED" },
    ]);

    expect(await fingerprintsOf({ status: "FAILED" })).toEqual({ found: ["failed"], total: 1 });
  });
});
