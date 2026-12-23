import { parse } from "csv-parse/sync";
import { describe, expect, it } from "vitest";
import { CATEGORIES } from "../src/classifier.js";
import type { DatasetTicket } from "../src/evaluation/dataset.js";
import { selectItems, toLabellingCsv } from "../src/evaluation/labelling.js";
import { fingerprintErrorLog } from "../src/fingerprint.js";

// 40 tickets in each category, and 40 that fit none.
const tickets: DatasetTicket[] = [...CATEGORIES, undefined].flatMap((category, group) =>
  Array.from({ length: 40 }, (_, index) => ({
    id: `ticket-${group * 40 + index + 1}`,
    subject: `Subject ${group}-${index}`,
    body: `Body ${group}-${index}`,
    category,
    priority: "P2",
  })),
);
const items = selectItems(tickets);
const ticketsIn = (split: string) =>
  items.filter((item) => item.split === split && item.source === "ticket");
const countByCategory = (selected: { id: string }[]) =>
  [...CATEGORIES, undefined].map(
    (category) =>
      selected.filter(({ id }) => tickets.find((ticket) => ticket.id === id)?.category === category)
        .length,
  );

describe("selectItems", () => {
  it("picks 50 threshold items and 100 test items, each once", () => {
    const count = (split: string) => items.filter((item) => item.split === split).length;

    expect([ticketsIn("threshold").length, count("threshold")]).toEqual([35, 50]);
    expect([ticketsIn("test").length, count("test")]).toEqual([70, 100]);
    expect(new Set(items.map(({ id }) => id)).size).toBe(150);
  });

  it("spreads tickets evenly over the categories and leaves out those without one", () => {
    expect(countByCategory(ticketsIn("threshold"))).toEqual([6, 6, 6, 6, 6, 5, 0]);
    expect(countByCategory(ticketsIn("test"))).toEqual([12, 12, 12, 11, 11, 12, 0]);
  });

  it("gives the same items in the same order, whatever the order of the tickets", () => {
    expect(selectItems([...tickets].reverse())).toEqual(items);
  });

  it("uses a different error for each of the 45 error logs", () => {
    const errorLogs = items.filter(({ source }) => source !== "ticket");
    const fingerprints = errorLogs.map(({ text }) => fingerprintErrorLog("any", text));

    expect(new Set(fingerprints).size).toBe(45);
    expect(errorLogs.every(({ text }) => !/[{}]/.test(text))).toBe(true);
  });

  it("refuses to continue when a category has too few tickets", () => {
    const withoutAuth = tickets.filter(({ category }) => category !== "auth");

    expect(() => selectItems(withoutAuth)).toThrow(/auth/);
  });
});

describe("toLabellingCsv", () => {
  it("leaves category and priority empty and shows none of the dataset's labels", () => {
    const rows: Record<string, string>[] = parse(toLabellingCsv(items), { columns: true, bom: true });

    expect(rows).toHaveLength(150);
    for (const row of rows) {
      expect(Object.keys(row)).toEqual(["id", "split", "source", "text", "category", "priority"]);
      expect([row.category, row.priority]).toEqual(["", ""]);
    }
  });

  it("keeps quotes, commas and line breaks in the text", () => {
    const text = 'He said "no", then\nleft';
    const csv = toLabellingCsv([{ id: "ticket-1", split: "test", source: "ticket", text }]);

    expect(parse(csv, { columns: true, bom: true })).toMatchObject([{ text }]);
  });
});
