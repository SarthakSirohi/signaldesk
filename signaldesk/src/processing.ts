import type { Db, UpdateFilter, WithId } from "mongodb";
import type { Classification, Classify } from "./classifier.js";
import { type Incident, incidents } from "./database.js";

// Must stay longer than the 2-minute LLM timeout (ADR 0001).
const LOCK_MS = 5 * 60 * 1000;
const RETRY_DELAYS_MS = [30 * 1000, 2 * 60 * 1000, 10 * 60 * 1000];
const MAX_TRIES = RETRY_DELAYS_MS.length + 1;

export interface ProcessedIncident {
  incident: WithId<Incident>;
  /** "lock lost" means that another worker took over, so this result was not saved. */
  outcome: "done" | "will retry" | "failed" | "lock lost";
  error?: string;
}

/** Claims and classifies one incident. Returns null when none can be claimed. */
export async function processNextIncident(
  db: Db,
  classify: Classify,
  getNow = () => new Date(),
): Promise<ProcessedIncident | null> {
  await failAbandonedIncidents(db, getNow());
  const incident = await claimIncident(db, getNow());
  if (!incident) return null;

  let classification: Classification;
  try {
    classification = await classify(incident.text);
  } catch (error) {
    return recordFailure(db, incident, error, getNow());
  }

  const saved = await finishClaim(db, incident, {
    $set: { status: "DONE", classification },
    $unset: { claimableAt: "" },
  });
  return { incident, outcome: saved ? "done" : "lock lost" };
}

/** Claims the incident that has waited longest, or returns null when none can be claimed. */
export function claimIncident(db: Db, now: Date): Promise<WithId<Incident> | null> {
  return incidents(db).findOneAndUpdate(
    // A PROCESSING incident is claimable once its lock expires, because its worker has stopped.
    { status: { $in: ["NEW", "PROCESSING"] }, claimableAt: { $lte: now }, tries: { $lt: MAX_TRIES } },
    {
      // Counted now, so that an incident which crashes the worker still runs out of tries.
      $inc: { tries: 1 },
      $set: { status: "PROCESSING", claimableAt: new Date(now.getTime() + LOCK_MS) },
    },
    { sort: { claimableAt: 1 }, returnDocument: "after" },
  );
}

async function recordFailure(
  db: Db,
  incident: WithId<Incident>,
  cause: unknown,
  now: Date,
): Promise<ProcessedIncident> {
  const error = cause instanceof Error ? cause.message : String(cause);
  const retryDelay = RETRY_DELAYS_MS[incident.tries - 1];

  const saved = await finishClaim(
    db,
    incident,
    retryDelay === undefined
      ? { $set: { status: "FAILED", lastError: error }, $unset: { claimableAt: "" } }
      : {
          $set: {
            status: "NEW",
            lastError: error,
            claimableAt: new Date(now.getTime() + retryDelay),
          },
        },
  );
  if (!saved) return { incident, outcome: "lock lost", error };
  return { incident, outcome: retryDelay === undefined ? "failed" : "will retry", error };
}

/** Saves the end of a try, unless another worker has claimed the incident since. */
async function finishClaim(
  db: Db,
  { _id, tries }: WithId<Incident>,
  update: UpdateFilter<Incident>,
): Promise<boolean> {
  // Every claim raises tries, so an unchanged number means that the claim is still ours.
  const result = await incidents(db).updateOne({ _id, tries, status: "PROCESSING" }, update);
  return result.matchedCount === 1;
}

/** Marks incidents FAILED when their worker crashed during the last try. */
async function failAbandonedIncidents(db: Db, now: Date): Promise<void> {
  await incidents(db).updateMany(
    { status: "PROCESSING", claimableAt: { $lte: now }, tries: { $gte: MAX_TRIES } },
    {
      $set: { status: "FAILED", lastError: "The worker stopped before finishing the last try" },
      $unset: { claimableAt: "" },
    },
  );
}
