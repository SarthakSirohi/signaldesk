import type { Db, WithId } from "mongodb";
import { z } from "zod";
import { CATEGORIES, PRIORITIES } from "./classifier.js";
import { findIncident, type Incident, incidents, labelsOf } from "./database.js";
import { actionsFor } from "./rules.js";

/**
 * What a reviewer submits: only the corrections, so {} approves. Strict, so that a misspelt
 * correction is refused instead of approving.
 */
export const submittedReviewSchema = z.strictObject(
  {
    category: z.enum(CATEGORIES, `must be one of: ${CATEGORIES.join(", ")}`).optional(),
    priority: z.enum(PRIORITIES, `must be one of: ${PRIORITIES.join(", ")}`).optional(),
  },
  "must be {} to approve, or a JSON object with only a corrected category, priority or both",
);

export type SubmittedReview = z.output<typeof submittedReviewSchema>;

export type ReviewResult =
  | { outcome: "reviewed"; incident: WithId<Incident> }
  | { outcome: "not found" }
  | { outcome: "not reviewable"; status: Incident["status"] }
  /** There is nothing to approve, so the reviewer must give both a category and a priority. */
  | { outcome: "incomplete" };

/** Saves a human's decision about an incident, together with the actions that it calls for. */
export async function reviewIncident(
  db: Db,
  id: string,
  submitted: SubmittedReview,
  now: Date,
): Promise<ReviewResult> {
  const incident = await findIncident(db, id);
  if (!incident) return { outcome: "not found" };
  const { _id, status } = incident;
  if (status !== "NEEDS_REVIEW" && status !== "FAILED") return { outcome: "not reviewable", status };

  const current = labelsOf(incident);
  const category = submitted.category ?? current?.category;
  const priority = submitted.priority ?? current?.priority;
  if (!category || !priority) return { outcome: "incomplete" };

  // Sent actions are kept even when no longer called for, because they did happen.
  const sent = (incident.actions ?? []).filter(({ sentAt }) => sentAt);
  const unsent = actionsFor({ category, priority })
    .filter((type) => !sent.some((action) => action.type === type))
    .map((type) => ({ type }));

  const review = { category, priority, reviewedAt: now, isInKnowledgeBase: false };
  const fields = { review, actions: [...unsent, ...sent] };
  const reviewed = await incidents(db).findOneAndUpdate(
    { _id, status },
    unsent.length > 0
      ? { $set: { ...fields, status: "ACTION_PENDING", actionTries: 0, claimableAt: now } }
      : { $set: { ...fields, status: "DONE" }, $unset: { claimableAt: "" } },
    { returnDocument: "after" },
  );
  // Somebody else reviewed it at the same moment, so look at what it has become.
  if (!reviewed) return reviewIncident(db, id, submitted, now);
  return { outcome: "reviewed", incident: reviewed };
}
