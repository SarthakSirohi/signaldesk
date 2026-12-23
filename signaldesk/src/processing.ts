import type { Db, UpdateFilter, WithId } from "mongodb";
import { type Incident, incidents } from "./database.js";
import { errorMessage, LOCK_EXPIRED, LOCK_MS, MAX_TRIES, nextTryAt } from "./retries.js";
import { actionsFor } from "./rules.js";
import type { Triage, TriageResult } from "./triage.js";

export interface ProcessedIncident {
  incident: WithId<Incident>;
  /**
   * "lock lost" means that another worker took over, so this result was not saved.
   * "given back" means that this worker is stopping, so the try does not count.
   */
  outcome:
    | "done"
    | "actions pending"
    | "needs review"
    | "will retry"
    | "failed"
    | "lock lost"
    | "given back";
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

  return saveResult(db, incident, result, getNow());
}

/** Saves the result, together with everything that must still be sent because of it. */
async function saveResult(
  db: Db,
  incident: WithId<Incident>,
  { needsReview, ...fields }: TriageResult,
  now: Date,
): Promise<ProcessedIncident> {
  const save = async (update: UpdateFilter<Incident>, outcome: ProcessedIncident["outcome"]) => {
    const saved = await finishClaim(db, incident, update);
    return { incident, outcome: saved ? outcome : "lock lost" } as const;
  };

  if (needsReview) {
    const reviewNotice = { tries: 0, claimableAt: now };
    return save(
      { $set: { ...fields, status: "NEEDS_REVIEW", reviewNotice }, $unset: { claimableAt: "" } },
      "needs review",
    );
  }

  const actions = actionsFor(fields.classification).map((type) => ({ type }));
  if (actions.length === 0) {
    return save({ $set: { ...fields, status: "DONE", actions }, $unset: { claimableAt: "" } }, "done");
  }
  return save(
    { $set: { ...fields, status: "ACTION_PENDING", actions, actionTries: 0, claimableAt: now } },
    "actions pending",
  );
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
  const lastError = LOCK_EXPIRED;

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
  const error = errorMessage(cause);
  const claimableAt = nextTryAt(incident.tries, now);

  let saved: boolean;
  let outcome: ProcessedIncident["outcome"];
  if (!claimableAt) {
    outcome = "failed";
    saved = await finishClaim(db, incident, {
      $set: { status: "FAILED", lastError: error },
      $unset: { claimableAt: "" },
    });
  } else {
    outcome = "will retry";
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
