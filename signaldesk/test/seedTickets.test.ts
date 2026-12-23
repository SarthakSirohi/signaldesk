import { describe, expect, it } from "vitest";
import { CATEGORIES, type Category } from "../src/classifier.js";
import type { DatasetTicket } from "../src/evaluation/dataset.js";
import type { EvaluationItem } from "../src/evaluation/evaluationItems.js";
import { findOverlaps, selectSeedTickets } from "../src/evaluation/seedTickets.js";

const item: EvaluationItem = {
  id: "ticket-1",
  split: "test",
  text: "Data analytics malfunction\n\nA financial organization saw interruptions in Outlook, probably caused by a server overload.",
  category: "outage",
  priority: "P1",
};
const ticket = (id: string, subject: string, body: string, category?: Category): DatasetTicket => ({
  id,
  subject,
  body,
  category,
  priority: "P1",
});
const [subject = "", body = ""] = item.text.split("\n\n");
const itself = ticket("ticket-1", subject, body, "outage");
const exactCopy = ticket("ticket-2", subject, body, "outage");
const reworded = ticket(
  "ticket-3",
  "Data analytics problem",
  "A financial institution saw outages in Outlook, likely caused by a server overload.",
  "outage",
);
const different = ticket(
  "ticket-4",
  "Website unreachable",
  "Nobody in our office can open the online shop since this morning.",
  "outage",
);

describe("selectSeedTickets", () => {
  it("rejects evaluation items, exact copies and near copies, but keeps a different ticket", () => {
    const selected = selectSeedTickets([itself, exactCopy, reworded, different], [item]);

    expect(selected).toEqual([different]);
  });

  it("rejects tickets that don't clearly fit a category", () => {
    expect(selectSeedTickets([{ ...different, category: undefined }], [item])).toEqual([]);
  });

  it("keeps only one of several tickets that are near copies of each other", () => {
    expect(selectSeedTickets([exactCopy, reworded], [])).toHaveLength(1);
  });

  it("keeps at most 120 tickets per category, and always the same ones", () => {
    const tickets = CATEGORIES.flatMap((category, group) =>
      Array.from({ length: 130 }, (_, index) =>
        ticket(`${category}-${index}`, `subject${group}x${index}`, `body${group}x${index}`, category),
      ),
    );

    const selected = selectSeedTickets(tickets, []);

    for (const category of CATEGORIES) {
      expect(selected.filter((entry) => entry.category === category)).toHaveLength(120);
    }
    expect(selectSeedTickets([...tickets].reverse(), [])).toEqual(selected);
  });
});

it("finds the entries that are exact or near copies of an evaluation item", () => {
  const entries = [exactCopy, reworded, different].map((entry) => ({
    id: entry.id,
    text: `${entry.subject}\n\n${entry.body}`,
  }));

  expect(findOverlaps(entries, [item])).toEqual({
    exact: [{ entry: "ticket-2", item: "ticket-1" }],
    near: [{ entry: "ticket-3", item: "ticket-1" }],
  });
});
