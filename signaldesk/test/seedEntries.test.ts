import { describe, expect, it } from "vitest";
import { CATEGORIES, type Category } from "../src/classifier.js";
import { type DatasetTicket, textOf } from "../src/evaluation/dataset.js";
import type { EvaluationItem } from "../src/evaluation/evaluationItems.js";
import { findNearCopies, selectSeedEntries } from "../src/evaluation/seedEntries.js";
import type { Embed } from "../src/knowledgeBase.js";

const ticket = (id: string, subject: string, body: string, category?: Category): DatasetTicket => ({
  id,
  subject,
  body,
  category,
  priority: "P1",
});
const itself = ticket(
  "ticket-1",
  "Data analytics malfunction",
  "A financial organization saw interruptions in Outlook, probably caused by a server overload.",
  "outage",
);
const item: EvaluationItem = {
  id: itself.id,
  split: "test",
  text: textOf(itself),
  category: "outage",
  priority: "P1",
};
const exactCopy = { ...itself, id: "ticket-2" };
const sameWords = ticket(
  "ticket-3",
  "Data analytics problem",
  "A financial institution saw outages in Outlook, likely caused by a server overload.",
  "outage",
);
const sameMeaning = ticket("ticket-4", "Reports down", "Our bank cannot open its mail.", "outage");
const different = ticket(
  "ticket-5",
  "Website unreachable",
  "Nobody in our office can open the online shop since this morning.",
  "outage",
);

// Stands in for the embedding model: only the item and sameMeaning point in the same direction.
const embed: Embed = async (text) =>
  [textOf(itself), textOf(sameMeaning)].includes(text) ? [1, 0] : [0, 1];

describe("selectSeedEntries", () => {
  it("rejects evaluation items and their near copies, but keeps a different ticket", async () => {
    const tickets = [itself, exactCopy, sameWords, sameMeaning, different];

    expect(await selectSeedEntries(tickets, [item], embed)).toEqual([
      {
        _id: "ticket-5",
        origin: "seed",
        text: textOf(different),
        category: "outage",
        priority: "P1",
        embedding: [0, 1],
      },
    ]);
  });

  it("rejects tickets that don't clearly fit a category", async () => {
    const unclear = { ...different, category: undefined };

    expect(await selectSeedEntries([unclear], [item], embed)).toEqual([]);
  });

  it("keeps only one of several tickets that share most of their words", async () => {
    expect(await selectSeedEntries([exactCopy, sameWords], [], embed)).toHaveLength(1);
  });

  it("keeps at most 120 tickets per category, and always the same ones", async () => {
    const tickets = CATEGORIES.flatMap((category, group) =>
      Array.from({ length: 130 }, (_, index) =>
        ticket(`${category}-${index}`, `subject${group}x${index}`, `body${group}x${index}`, category),
      ),
    );

    const selected = await selectSeedEntries(tickets, [], embed);

    for (const category of CATEGORIES) {
      expect(selected.filter((entry) => entry.category === category)).toHaveLength(120);
    }
    expect(await selectSeedEntries([...tickets].reverse(), [], embed)).toEqual(selected);
  });
});

it("finds entries that are exact or near copies of an evaluation item", async () => {
  const entries = await Promise.all(
    [exactCopy, sameWords, sameMeaning, different].map(async (entry) => ({
      _id: entry.id,
      text: textOf(entry),
      embedding: await embed(textOf(entry)),
    })),
  );

  expect(await findNearCopies(entries, [item], embed)).toEqual({
    exact: [{ entry: "ticket-2", item: "ticket-1" }],
    near: [
      { entry: "ticket-3", item: "ticket-1" },
      { entry: "ticket-4", item: "ticket-1" },
    ],
  });
});
