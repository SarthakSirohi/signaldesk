import { type Collection, type Db, MongoServerError, ObjectId, type WithId } from "mongodb";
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
  // Set when mock mode only recorded it.
  isMock?: true;
}

// The Slack message that tells reviewers about an uncertain incident. Not an action.
export interface ReviewNotice {
  tries: number;
  // When a worker may send it. Absent once it is sent or no tries are left.
  claimableAt?: Date;
  sentAt?: Date;
  // Set when mock mode only recorded it.
  isMock?: true;
  lastError?: string;
}

// What the rules, the knowledge base and messages need from a decision.
export type Labels = Pick<Classification, "category" | "priority">;

// A human's decision about an incident. It wins over the classification.
export interface Review extends Labels {
  reviewedAt: Date;
  // Whether the worker has added it, so that later incidents can find it.
  isInKnowledgeBase: boolean;
}

export interface Incident {
  fingerprint: string;
  // Whether it still absorbs repeats. Says nothing about its status (ADR 0002).
  isOpen: boolean;
  status: (typeof INCIDENT_STATUSES)[number];
  // The machine that the error logs came from, or "ticket".
  source: string;
  // The original text of the first error log, or the ticket's subject and body.
  text: string;
  // Only on a ticket's incident.
  ticket?: Ticket;
  count: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  // How many claims count as tries: all but those given back. Also identifies the latest claim.
  tries: number;
  // When a worker may claim it: at once, after a retry delay, or when the current lock expires.
  // While ACTION_PENDING, the same for sending its actions. Absent when nothing is left to do.
  claimableAt?: Date;
  classification?: Classification;
  // In full, best first. The LLM was shown the start of each.
  examples?: Example[];
  // The share of the 5 examples with the same category.
  agreement?: number;
  // The average of LLM confidence and agreement. Below the threshold, a human must review it.
  finalConfidence?: number;
  // The latest review. The classification stays as the LLM gave it.
  review?: Review;
  // Saved with the result or the review. A review keeps those already sent, even when no rule still
  // calls for them.
  actions?: Action[];
  // Like tries, but for sending the actions.
  actionTries?: number;
  // Only on an incident that needed review.
  reviewNotice?: ReviewNotice;
  // Why the latest failed try failed. Kept after a later success.
  lastError?: string;
}

export function incidents(db: Db): Collection<Incident> {
  return db.collection<Incident>("incidents");
}

// Returns null when there is no such incident, also when the ID is malformed.
export async function findIncident(db: Db, id: string): Promise<WithId<Incident> | null> {
  return ObjectId.isValid(id) ? incidents(db).findOne({ _id: new ObjectId(id) }) : null;
}

export interface IncidentPage {
  incidents: WithId<Incident>[];
  // How many there are in total, on all pages.
  total: number;
}

// Returns one page of incidents, most recently seen first.
export async function listIncidents(
  db: Db,
  { status, limit, offset }: { status?: Incident["status"]; limit: number; offset: number },
): Promise<IncidentPage> {
  const filter = status ? { status } : {};
  const [found, total] = await Promise.all([
    incidents(db).find(filter).sort({ lastSeenAt: -1, _id: -1 }).skip(offset).limit(limit).toArray(),
    incidents(db).countDocuments(filter),
  ]);
  return { incidents: found, total };
}

// The category and priority that count: the review's, or else the classification's.
export function labelsOf(incident: { review?: Labels; classification?: Labels }) {
  return incident.review ?? incident.classification;
}

// The fields that every new incident starts with, ready to be claimed at once.
export function newIncidentFields(now: Date) {
  return { status: "NEW", firstSeenAt: now, tries: 0, claimableAt: now } as const;
}

// Whether a write failed because an open incident with that fingerprint already exists.
export function isDuplicateKey(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000;
}

// Safe to run again: MongoDB skips an index that already exists.
export async function createIndexes(db: Db): Promise<void> {
  // Covers open incidents only, so closed ones may share a fingerprint (ADR 0002).
  await incidents(db).createIndex(
    { fingerprint: 1 },
    { name: "one_open_incident", unique: true, partialFilterExpression: { isOpen: true } },
  );
  // One incident per ticket, for good: a ticket that Kafka delivers again must not start another.
  await incidents(db).createIndex(
    { "ticket.id": 1 },
    { name: "one_incident_per_ticket", unique: true, sparse: true },
  );
  // Lists incidents, newest first. The ID gives those with the same time a fixed order.
  await incidents(db).createIndex({ lastSeenAt: -1, _id: -1 }, { name: "newest" });
  await incidents(db).createIndex(
    { status: 1, lastSeenAt: -1, _id: -1 },
    { name: "newest_by_status" },
  );
  // The worker looks for an incident to claim every second.
  await incidents(db).createIndex({ status: 1, claimableAt: 1 }, { name: "claimable" });
  await incidents(db).createIndex(
    { "reviewNotice.claimableAt": 1 },
    { name: "unsent_review_notice", sparse: true },
  );
  await incidents(db).createIndex(
    { "review.reviewedAt": 1 },
    {
      name: "review_to_add",
      partialFilterExpression: { "review.isInKnowledgeBase": false },
    },
  );
}
