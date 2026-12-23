import type { Db } from "mongodb";
import { incidents } from "./database.js";
import { type Embed, knowledgeBase } from "./knowledgeBase.js";

/**
 * Adds one reviewed incident to the knowledge base, so that it can help later classifications.
 * Returns the entry's ID, or null when every review has been added. Needs no claim: after a crash,
 * or with a second worker, the same entry is written again. A worker that stalls for so long that
 * the incident is reviewed again meanwhile could restore the older labels, which we accept.
 */
export async function addNextReviewEntry(db: Db, embed: Embed): Promise<string | null> {
  const incident = await incidents(db).findOne(
    { "review.isInKnowledgeBase": false },
    { sort: { "review.reviewedAt": 1 } },
  );
  if (!incident?.review) return null;
  const { _id, text, review } = incident;

  const id = `review-${_id}`;
  const { category, priority, reviewedAt } = review;
  await knowledgeBase(db).replaceOne(
    { _id: id },
    { origin: "review", text, category, priority, embedding: await embed(text) },
    { upsert: true },
  );
  // A newer review has another time. It stays unmarked, and so replaces this entry next.
  await incidents(db).updateOne(
    { _id, "review.reviewedAt": reviewedAt },
    { $set: { "review.isInKnowledgeBase": true } },
  );
  return id;
}
