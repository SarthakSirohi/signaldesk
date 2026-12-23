import { createHash } from "node:crypto";
import { CATEGORIES } from "../classifier.js";
import type { DatasetTicket } from "./dataset.js";
import { LABELLING_ERROR_TEMPLATES } from "./labellingErrors.js";

const THRESHOLD_TICKETS = 35;
const TOTAL_TICKETS = 105;
const THRESHOLD_ERRORS = 15;

export interface LabellingItem {
  id: string;
  /** Threshold items choose the threshold. Test items are kept for the final comparison. */
  split: "threshold" | "test";
  source: string;
  text: string;
}

/** Selects the 150 items to label by hand. The same tickets always give the same items. */
export function selectItems(tickets: DatasetTicket[]): LabellingItem[] {
  const ticketItems = pickEvenly(tickets).map(({ id, subject, body }, index) => ({
    id,
    split: index < THRESHOLD_TICKETS ? ("threshold" as const) : ("test" as const),
    source: "ticket",
    text: `${subject}\n\n${body}`,
  }));

  const errors = LABELLING_ERROR_TEMPLATES.map((template, index) => ({
    ...template,
    id: `error-${index + 1}`,
  }));
  const errorItems = shuffle(errors).map(({ id, machine, text }, index) => ({
    id,
    split: index < THRESHOLD_ERRORS ? ("threshold" as const) : ("test" as const),
    source: machine,
    text: fillIn(text, id),
  }));

  return shuffle([...ticketItems, ...errorItems]);
}

/** Takes one ticket from each category in turn, so any part of the result is evenly spread. */
function pickEvenly(tickets: DatasetTicket[]): DatasetTicket[] {
  const byCategory = CATEGORIES.map((category) =>
    shuffle(tickets.filter((ticket) => ticket.category === category)),
  );

  return Array.from({ length: TOTAL_TICKETS }, (_, index) => {
    const category = index % CATEGORIES.length;
    const ticket = byCategory[category]?.[Math.floor(index / CATEGORIES.length)];
    if (!ticket) throw new Error(`Too few tickets in category ${CATEGORIES[category]}`);
    return ticket;
  });
}

/** Mixes items in an order that looks random but depends only on their IDs. */
function shuffle<Item extends { id: string }>(items: Item[]): Item[] {
  return items
    .map((item) => ({ item, position: hash(item.id) }))
    .sort((a, b) => (a.position < b.position ? -1 : 1))
    .map(({ item }) => item);
}

/** Replaces the placeholders with realistic details that depend only on the item's ID. */
function fillIn(template: string, id: string): string {
  const bytes = createHash("sha256").update(id).digest();
  return template
    .replaceAll("{number}", String(1000 + (bytes.readUInt16BE(0) % 9000)))
    .replaceAll("{ip}", `10.0.${bytes[2]}.${bytes[3]}`)
    .replaceAll("{id}", bytes.toString("hex", 4, 10));
}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** The file to label. It must never contain the dataset's own labels. */
export function toLabellingCsv(items: LabellingItem[]): string {
  const rows = [
    ["id", "split", "source", "text", "category", "priority"],
    ...items.map(({ id, split, source, text }) => [id, split, source, text, "", ""]),
  ];
  const lines = rows.map((row) =>
    row.map((value) => `"${value.replaceAll('"', '""')}"`).join(","),
  );
  // Excel needs the byte order mark at the start to read the file as UTF-8.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
