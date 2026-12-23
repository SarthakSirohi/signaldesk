import { type Collection, type Db, MongoServerError } from "mongodb";
import type { Classification } from "./classifier.js";
import type { Example } from "./knowledgeBase.js";
import type { ActionType } from "./rules.js";
import type { Ticket } from "./tickets.js";

export const INCIDENT_STATUSES = [
  "NEW",
  "PROCESSING",
  "NEEDS_REVIEW",
  "ACTION_PENDING",
  "DONE",
  "FAILED",
] as const;

export interface Action {
  type: ActionType;
  sentAt?: Date;
  /** Set when mock mode only recorded it. */
  isMock?: true;
}

/** The Slack message that tells reviewers about an uncertain incident. Not an action. */
export interface ReviewNotice {
  tries: number;
  /** When a worker may send it. Absent once it is sent or no tries are left. */
  claimableAt?: Date;
  sentAt?: Date;
  /** Set when mock mode only recorded it. */
  isMock?: true;
  lastError?: string;
}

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
  /** How many claims count as tries: all but those given back. Also identifies the latest claim. */
  tries: number;
  /**
   * When a worker may claim it: at once, after a retry delay, or when the current lock expires.
   * While ACTION_PENDING, the same for sending its actions. Absent when nothing is left to do.
   */
  claimableAt?: Date;
  classification?: Classification;
  /** In full, best first. The LLM was shown the start of each. */
  examples?: Example[];
  /** The share of the 5 examples with the same category. */
  agreement?: number;
  /** The average of LLM confidence and agreement. Below the threshold, a human must review it. */
  finalConfidence?: number;
  /** Saved with the result, unless it needs review. Empty when no rule matches. */
  actions?: Action[];
  /** Like tries, but for sending the actions. */
  actionTries?: number;
  /** Only on an incident that needed review. */
  reviewNotice?: ReviewNotice;
  /** Why the latest failed try failed. Kept after a later success. */
  lastError?: string;
}

export function incidents(db: Db): Collection<Incident> {
  return db.collection<Incident>("incidents");
}

/** The fields that every new incident starts with, ready to be claimed at once. */
export function newIncidentFields(now: Date) {
  return { status: "NEW", firstSeenAt: now, tries: 0, claimableAt: now } as const;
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
  // The worker looks for an incident to claim every second.
  await incidents(db).createIndex({ status: 1, claimableAt: 1 }, { name: "claimable" });
  await incidents(db).createIndex(
    { "reviewNotice.claimableAt": 1 },
    { name: "unsent_review_notice", sparse: true },
  );
}
