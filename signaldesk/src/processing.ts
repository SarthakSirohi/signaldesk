import type { Db, UpdateFilter, WithId } from "mongodb";
import { type Incident, incidents } from "./database.js";
import type { Triage, TriageResult } from "./triage.js";

// Must stay longer than the 2-minute LLM timeout (ADR 0001).
const LOCK_MS = 5 * 60 * 1000;
const RETRY_DELAYS_MS = [30 * 1000, 2 * 60 * 1000, 10 * 60 * 1000];
const MAX_TRIES = RETRY_DELAYS_MS.length + 1;

export interface ProcessedIncident {
  incident: WithId<Incident>;
  /**
   * "lock lost" means that another worker took over, so this result was not saved.
   * "given back" means that this worker is stopping, so the try does not count.
   */
  outcome: "done" | "needs review" | "will retry" | "failed" | "lock lost" | "given back";
  error?: string;
}

/** Claims and classifies one incident. Returns null when none can be claimed. */
export async function processNextIncident(
  db: Db,
  triage: Triage,
  getNow = () => new Date(),
  stopping?: AbortSignal,
): Promise<ProcessedIncident | null> {
  const incident = await claimIncident(db, getNow());
  if (!incident) return null;

  let result: TriageResult;
  try {
    result = await triage(incident.text);
  } catch (error) {
    if (stopping?.aborted) return giveBack(db, incident, getNow());
    return recordFailure(db, incident, error, getNow());
  }

  const { needsReview, ...fields } = result;
  const saved = await finishClaim(db, incident, {
    $set: { status: needsReview ? "NEEDS_REVIEW" : "DONE", ...fields },
    $unset: { claimableAt: "" },
  });
  if (!saved) return { incident, outcome: "lock lost" };
  return { incident, outcome: needsReview ? "needs review" : "done" };
}

/** Claims the incident that has waited longest, or returns null when none can be claimed. */
export async function claimIncident(db: Db, now: Date): Promise<WithId<Incident> | null> {
  await releaseExpiredClaims(db, now);

  return incidents(db).findOneAndUpdate(
    { status: "NEW", claimableAt: { $lte: now } },
    {
      // Counted now, so that an incident which crashes the worker still runs out of tries.
      $inc: { tries: 1 },
      $set: { status: "PROCESSING", claimableAt: new Date(now.getTime() + LOCK_MS) },
    },
    { sort: { claimableAt: 1 }, returnDocument: "after" },
  );
}

/** Ends claims whose lock has expired, usually because the worker crashed. */
async function releaseExpiredClaims(db: Db, now: Date): Promise<void> {
  const expired = { status: "PROCESSING", claimableAt: { $lte: now } } as const;
  const lastError = "No result was saved before the lock expired";

  await incidents(db).updateMany(
    { ...expired, tries: { $gte: MAX_TRIES } },
    { $set: { status: "FAILED", lastError }, $unset: { claimableAt: "" } },
  );
  await incidents(db).updateMany(
    { ...expired, tries: { $lt: MAX_TRIES } },
    { $set: { status: "NEW", lastError } },
  );
}

/** Ends a claim without counting the try, because the worker is stopping. */
async function giveBack(
  db: Db,
  incident: WithId<Incident>,
  now: Date,
): Promise<ProcessedIncident> {
  const saved = await finishClaim(db, incident, {
    $set: { status: "NEW", claimableAt: now },
    $inc: { tries: -1 },
  });
  return { incident, outcome: saved ? "given back" : "lock lost" };
}

async function recordFailure(
  db: Db,
  incident: WithId<Incident>,
  cause: unknown,
  now: Date,
): Promise<ProcessedIncident> {
  const error = cause instanceof Error ? cause.message : String(cause);
  const retryDelay = RETRY_DELAYS_MS[incident.tries - 1];

  let saved: boolean;
  let outcome: ProcessedIncident["outcome"];
  if (retryDelay === undefined) {
    outcome = "failed";
    saved = await finishClaim(db, incident, {
      $set: { status: "FAILED", lastError: error },
      $unset: { claimableAt: "" },
    });
  } else {
    outcome = "will retry";
    const claimableAt = new Date(now.getTime() + retryDelay);
    saved = await finishClaim(db, incident, {
      $set: { status: "NEW", lastError: error, claimableAt },
    });
  }
  return { incident, outcome: saved ? outcome : "lock lost", error };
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
