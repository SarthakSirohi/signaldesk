import type { Db, WithId } from "mongodb";
import { type Incident, incidents } from "./database.js";
import { actionMessage, type ClassifiedIncident, reviewNoticeMessage } from "./messages.js";
import { errorMessage, LOCK_EXPIRED, LOCK_MS, MAX_TRIES, nextTryAt } from "./retries.js";
import type { Sender } from "./senders.js";

export interface SendingResult {
  incident: WithId<Incident>;
  /** How many times sending has been tried, including this one. */
  tries: number;
  outcome: "sent" | "will retry" | "failed";
  error?: string;
}

/**
 * Sends the unsent actions of one ACTION_PENDING incident. Returns null when none is due.
 * A crash between sending and marking an action repeats it (ADR 0005).
 */
export async function sendNextActions(
  db: Db,
  sender: Sender,
  getNow = () => new Date(),
): Promise<SendingResult | null> {
  const incident = await claimActions(db, getNow());
  if (!incident) return null;
  const { _id, actions = [], actionTries: tries = 1 } = incident;

  // Sent together, so that one service being down does not hold up the other.
  const unsent = actions.filter(({ sentAt }) => !sentAt);
  const results = await Promise.allSettled(
    unsent.map(async ({ type }) => {
      await sender.send(actionMessage(type, classified(incident)));
      const mark = { "actions.$.sentAt": getNow(), ...(sender.isMock && { "actions.$.isMock": true }) };
      await incidents(db).updateOne({ _id, "actions.type": type }, { $set: mark });
    }),
  );
  const errors = results.flatMap((result) =>
    result.status === "rejected" ? [errorMessage(result.reason)] : [],
  );

  // Every claim raises actionTries, so an unchanged number means that the claim is still ours.
  const claim = { _id, status: "ACTION_PENDING", actionTries: tries } as const;
  if (errors.length === 0) {
    await incidents(db).updateOne(claim, { $set: { status: "DONE" }, $unset: { claimableAt: "" } });
    return { incident, tries, outcome: "sent" };
  }

  const lastError = errors.join("; ");
  const claimableAt = nextTryAt(tries, getNow());
  await incidents(db).updateOne(
    claim,
    claimableAt
      ? { $set: { claimableAt, lastError } }
      : { $set: { status: "FAILED", lastError }, $unset: { claimableAt: "" } },
  );
  return { incident, tries, outcome: claimableAt ? "will retry" : "failed", error: lastError };
}

/**
 * Tells reviewers about one NEEDS_REVIEW incident. Returns null when no notice is due.
 * Never changes the status, so the incident can be reviewed whatever happens here.
 */
export async function sendNextReviewNotice(
  db: Db,
  sender: Sender,
  getNow = () => new Date(),
): Promise<SendingResult | null> {
  const incident = await claimReviewNotice(db, getNow());
  if (!incident) return null;
  const tries = incident.reviewNotice?.tries ?? 1;
  // Every claim raises tries, so an unchanged number means that the claim is still ours.
  const claim = { _id: incident._id, "reviewNotice.tries": tries };

  try {
    await sender.send(reviewNoticeMessage(classified(incident)));
  } catch (cause) {
    const error = errorMessage(cause);
    const claimableAt = nextTryAt(tries, getNow());
    const lastError = { "reviewNotice.lastError": error };
    await incidents(db).updateOne(
      claim,
      claimableAt
        ? { $set: { ...lastError, "reviewNotice.claimableAt": claimableAt } }
        : { $set: lastError, $unset: { "reviewNotice.claimableAt": "" } },
    );
    return { incident, tries, outcome: claimableAt ? "will retry" : "failed", error };
  }

  await incidents(db).updateOne(claim, {
    $set: {
      "reviewNotice.sentAt": getNow(),
      ...(sender.isMock && { "reviewNotice.isMock": true }),
    },
    $unset: { "reviewNotice.claimableAt": "" },
  });
  return { incident, tries, outcome: "sent" };
}

async function claimActions(db: Db, now: Date): Promise<WithId<Incident> | null> {
  const due = { status: "ACTION_PENDING", claimableAt: { $lte: now } } as const;

  // The worker crashed on the last try. If it had already sent everything, only DONE is missing.
  await incidents(db).updateMany(
    {
      ...due,
      actionTries: { $gte: MAX_TRIES },
      actions: { $elemMatch: { sentAt: { $exists: false } } },
    },
    { $set: { status: "FAILED", lastError: LOCK_EXPIRED }, $unset: { claimableAt: "" } },
  );
  return incidents(db).findOneAndUpdate(
    due,
    { $inc: { actionTries: 1 }, $set: { claimableAt: new Date(now.getTime() + LOCK_MS) } },
    { sort: { claimableAt: 1 }, returnDocument: "after" },
  );
}

async function claimReviewNotice(db: Db, now: Date): Promise<WithId<Incident> | null> {
  // A review changes the status, so a notice that is still unsent by then is never sent.
  const due = { status: "NEEDS_REVIEW", "reviewNotice.claimableAt": { $lte: now } } as const;

  // The worker crashed on the last try.
  await incidents(db).updateMany(
    { ...due, "reviewNotice.tries": { $gte: MAX_TRIES } },
    {
      $set: { "reviewNotice.lastError": LOCK_EXPIRED },
      $unset: { "reviewNotice.claimableAt": "" },
    },
  );
  return incidents(db).findOneAndUpdate(
    due,
    {
      $inc: { "reviewNotice.tries": 1 },
      $set: { "reviewNotice.claimableAt": new Date(now.getTime() + LOCK_MS) },
    },
    { sort: { "reviewNotice.claimableAt": 1 }, returnDocument: "after" },
  );
}

/** Actions and review notices are saved together with a classification, so there always is one. */
function classified(incident: WithId<Incident>): ClassifiedIncident {
  const { classification, finalConfidence } = incident;
  if (!classification || finalConfidence === undefined) {
    throw new Error("The incident has no classification to send");
  }
  return { ...incident, classification, finalConfidence };
}
