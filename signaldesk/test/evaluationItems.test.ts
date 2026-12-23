import { describe, expect, it } from "vitest";
import { CATEGORIES } from "../src/classifier.js";
import type { DatasetTicket } from "../src/evaluation/dataset.js";
import { selectItems } from "../src/evaluation/evaluationItems.js";

// Eight words that no other ticket has.
const ownWords = (name: string) =>
  Array.from({ length: 8 }, (_, index) => `${name}word${index}`).join(" ");

// 40 tickets in each category, and 40 that fit none.
const tickets: DatasetTicket[] = [...CATEGORIES, undefined].flatMap((category, group) =>
  Array.from({ length: 40 }, (_, index) => ({
    id: `ticket-${group * 40 + index + 1}`,
    subject: `Subject ${group}-${index}`,
    body: ownWords(`group${group}ticket${index}`),
    category,
    priority: "P2",
  })),
);
const items = selectItems(tickets);
const itemsIn = (split: string) => items.filter((item) => item.split === split);
const countByCategory = (split: string) =>
  CATEGORIES.map(
    (category) => itemsIn(split).filter((item) => item.category === category).length,
  );

describe("selectItems", () => {
  it("picks 35 threshold items and 70 test items, each once", () => {
    expect(itemsIn("threshold")).toHaveLength(35);
    expect(itemsIn("test")).toHaveLength(70);
    expect(new Set(items.map(({ id }) => id)).size).toBe(105);
  });

  it("spreads both evenly over the categories", () => {
    expect(countByCategory("threshold")).toEqual([6, 6, 6, 6, 6, 5]);
    expect(countByCategory("test")).toEqual([12, 12, 12, 11, 11, 12]);
  });

  it("keeps each ticket's text and labels", () => {
    for (const { id, text, category, priority } of items) {
      const ticket = tickets.find((candidate) => candidate.id === id);
      expect({ text, category, priority }).toEqual({
        text: `${ticket?.subject}\n\n${ticket?.body}`,
        category: ticket?.category,
        priority: ticket?.priority,
      });
    }
  });

  it("gives the same items in the same order, whatever the order of the tickets", () => {
    expect(selectItems([...tickets].reverse())).toEqual(items);
  });

  it("never picks two tickets that are near copies of each other", () => {
    const withCopies = tickets.flatMap((ticket) => [
      ticket,
      { ...ticket, id: `${ticket.id}-copy`, body: `${ticket.body} changed` },
    ]);

    const originals = selectItems(withCopies).map(({ id }) => id.replace("-copy", ""));

    expect(new Set(originals).size).toBe(105);
  });

  it("refuses to continue when a category has too few tickets", () => {
    const withoutAuth = tickets.filter(({ category }) => category !== "auth");

    expect(() => selectItems(withoutAuth)).toThrow(/auth/);
  });
});
