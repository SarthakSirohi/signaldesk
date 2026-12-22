import type { Collection, Db } from "mongodb";

export interface Incident {
  fingerprint: string;
  isOpen: boolean;
}

export function incidents(db: Db): Collection<Incident> {
  return db.collection<Incident>("incidents");
}

/** Safe to run again: MongoDB skips an index that already exists. */
export async function createIndexes(db: Db): Promise<void> {
  // Covers open incidents only, so closed ones may share a fingerprint (ADR 0002).
  await incidents(db).createIndex(
    { fingerprint: 1 },
    { name: "one_open_incident", unique: true, partialFilterExpression: { isOpen: true } },
  );
}
