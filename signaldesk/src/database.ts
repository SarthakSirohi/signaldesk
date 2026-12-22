import { type Collection, type Db, MongoServerError } from "mongodb";
import type { Ticket } from "./tickets.js";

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
  /** The machine that the error logs came from, or "ticket". */
  source: string;
  /** The original text of the first error log, or the ticket's subject and body. */
  text: string;
  /** Only on a ticket's incident. */
  ticket?: Ticket;
  count: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
}

export function incidents(db: Db): Collection<Incident> {
  return db.collection<Incident>("incidents");
}

/** Whether a write failed because an open incident with that fingerprint already exists. */
export function isDuplicateKey(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000;
}

/** Safe to run again: MongoDB skips an index that already exists. */
export async function createIndexes(db: Db): Promise<void> {
  // Covers open incidents only, so closed ones may share a fingerprint (ADR 0002).
  await incidents(db).createIndex(
    { fingerprint: 1 },
    { name: "one_open_incident", unique: true, partialFilterExpression: { isOpen: true } },
  );
}
