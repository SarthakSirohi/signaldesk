import type { Collection, Db } from "mongodb";

export const INCIDENT_STATUSES = [
  "NEW",
  "PROCESSING",
  "NEEDS_REVIEW",
  "ACTION_PENDING",
  "DONE",
  "FAILED",
] as const;

export interface Incident {
  fingerprint: string;
  /** Whether it still absorbs repeats. Says nothing about its status (ADR 0002). */
  isOpen: boolean;
  status: (typeof INCIDENT_STATUSES)[number];
  /** The machine that the error logs came from. */
  source: string;
  /** The original text of the first error log. */
  text: string;
  count: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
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
