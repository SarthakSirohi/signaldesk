import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { sendNextActions } from "../src/actions.js";
import { incidents } from "../src/database.js";
import {
  createSearchIndexes,
  EMBEDDING_DIMENSIONS,
  type Embed,
  findExamples,
  knowledgeBase,
} from "../src/knowledgeBase.js";
import { processNextIncident } from "../src/processing.js";
import { reviewIncident } from "../src/review.js";
import { addNextReviewEntry } from "../src/reviewEntries.js";
import { createTicketIncident } from "../src/tickets.js";
import type { Triage } from "../src/triage.js";
import { useTestDatabase } from "./testDatabase.js";

// A new name each time: MongoDB can mistake a deleted search index for a new one of the same name.
const db = useTestDatabase(`review_entries_${Date.now()}`);
beforeAll(async () => {
  await createSearchIndexes(db);
}, 60_000);
beforeEach(async () => {
  await knowledgeBase(db).deleteMany({});
});

const start = new Date("2026-12-23T10:00:00Z");
const later = (seconds: number) => new Date(start.getTime() + seconds * 1000);
const ticket = {
  id: "0b0e7c1e-6f0b-4b3a-9d53-0f3b8a4c1d11",
  subject: "Export stuck",
  body: "The PDF export never finishes.",
};
const text = "Export stuck\n\nThe PDF export never finishes.";

// Stands in for the embedding model: every text about exports gets the same direction.
const embed: Embed = async (value) =>
  Array.from({ length: EMBEDDING_DIMENSIONS }, (_, index) =>
    index === (/export/i.test(value) ? 0 : 1) ? 1 : 0.01,
  );

/** Processes one new ticket, which the LLM calls a P0 outage. Returns its incident's ID. */
async function processOne({ needsReview }: { needsReview: boolean }): Promise<string> {
  const triage: Triage = async () => ({
    classification: { category: "outage", priority: "P0", llmConfidence: 0.9, reason: "It hangs." },
    examples: [],
    agreement: 0,
    finalConfidence: 0.45,
    needsReview,
  });
  await createTicketIncident(db, ticket, start);
  await processNextIncident(db, triage, () => start);
  return String((await incidents(db).findOne())?._id);
}

const entries = () => knowledgeBase(db).find().toArray();

it("adds a reviewed incident once, with the reviewer's labels", async () => {
  const id = await processOne({ needsReview: true });
  await reviewIncident(db, id, { category: "bug", priority: "P2" }, later(60));

  expect(await addNextReviewEntry(db, embed)).toBe(`review-${id}`);
  expect(await addNextReviewEntry(db, embed)).toBeNull();

  expect(await entries()).toEqual([
    {
      _id: `review-${id}`,
      origin: "review",
      text,
      category: "bug",
      priority: "P2",
      embedding: await embed(text),
    },
  ]);
});

it("lets a later similar incident find it", async () => {
  const id = await processOne({ needsReview: true });
  await reviewIncident(db, id, { category: "bug", priority: "P2" }, later(60));
  await addNextReviewEntry(db, embed);

  // The search indexes follow the collection with a short delay.
  await vi.waitFor(
    async () =>
      expect(await findExamples(db, embed, "My export is stuck again")).toEqual([
        { id: `review-${id}`, text, category: "bug", priority: "P2" },
      ]),
    { timeout: 50_000, interval: 250 },
  );
  expect(await findExamples(db, embed, "My export is stuck again", { origin: "seed" })).toEqual([]);
}, 60_000);

it.each([true, false])("never adds an incident without a review (needs review: %s)", async (needsReview) => {
  await processOne({ needsReview });

  expect(await addNextReviewEntry(db, embed)).toBeNull();
  expect(await entries()).toEqual([]);
});

it("tries again after a failure", async () => {
  const id = await processOne({ needsReview: true });
  await reviewIncident(db, id, {}, later(60));
  const brokenEmbed: Embed = async () => {
    throw new Error("No model");
  };

  await expect(addNextReviewEntry(db, brokenEmbed)).rejects.toThrow("No model");

  expect(await addNextReviewEntry(db, embed)).toBe(`review-${id}`);
});

it("updates the same entry when the incident is reviewed again", async () => {
  const id = await processOne({ needsReview: true });
  await reviewIncident(db, id, {}, later(60));
  await addNextReviewEntry(db, embed);
  const failingSender = { isMock: false, send: () => Promise.reject(new Error("Down")) };
  for (const seconds of [60, 90, 210, 810]) {
    await sendNextActions(db, failingSender, () => later(seconds));
  }

  await reviewIncident(db, id, { category: "bug" }, later(900));
  await addNextReviewEntry(db, embed);

  expect(await entries()).toMatchObject([{ _id: `review-${id}`, category: "bug", priority: "P0" }]);
});

it("ends with the newer review when it arrives while the older one is being added", async () => {
  const id = await processOne({ needsReview: true });
  await reviewIncident(db, id, {}, later(60));
  const overtakenEmbed: Embed = async (value) => {
    // Its actions failed in the meantime, so it could be reviewed again.
    await incidents(db).updateOne({}, { $set: { status: "FAILED" } });
    await reviewIncident(db, id, { category: "bug" }, later(900));
    return embed(value);
  };

  await addNextReviewEntry(db, overtakenEmbed);
  await addNextReviewEntry(db, embed);

  expect(await entries()).toMatchObject([{ category: "bug" }]);
});
