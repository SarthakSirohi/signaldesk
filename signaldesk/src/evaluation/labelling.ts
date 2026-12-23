import { createHash } from "node:crypto";
import { CATEGORIES } from "../classifier.js";
import type { DatasetTicket } from "./dataset.js";
import { LABELLING_ERROR_TEMPLATES } from "./labellingErrors.js";

const THRESHOLD_TICKETS = 35;
const TOTAL_TICKETS = 105;
const THRESHOLD_ERRORS = 15;
/** Two tickets are near copies when they share more than this part of all their words. */
const NEAR_COPY_SHARE = 0.6;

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
    split: splitAt(index, THRESHOLD_TICKETS),
    source: "ticket",
    text: `${subject}\n\n${body}`,
  }));

  // The ID comes from the text, because a list position could hint at how the list was written.
  const errors = LABELLING_ERROR_TEMPLATES.map((template) => ({
    ...template,
    id: `error-${hash(template.text).slice(0, 8)}`,
  }));
  const errorItems = shuffle(errors, "select").map(({ id, machine, text }, index) => ({
    id,
    split: splitAt(index, THRESHOLD_ERRORS),
    source: machine,
    text: fillIn(text, id),
  }));

  // Reusing the "select" order would bunch each category together and give its items away.
  return shuffle([...ticketItems, ...errorItems], "file order");
}

function splitAt(index: number, thresholdCount: number): LabellingItem["split"] {
  return index < thresholdCount ? "threshold" : "test";
}

/** Takes one ticket from each category in turn, so any part of the result is evenly spread. */
function pickEvenly(tickets: DatasetTicket[]): DatasetTicket[] {
  const waiting = CATEGORIES.map((category) => ({
    category,
    tickets: shuffle(
      tickets.filter((ticket) => ticket.category === category),
      "select",
    ),
  }));
  const picked: DatasetTicket[] = [];

  while (picked.length < TOTAL_TICKETS) {
    for (const { category, tickets: candidates } of waiting) {
      if (picked.length === TOTAL_TICKETS) break;

      const next = candidates.findIndex((ticket) => !picked.some((other) => isNearCopy(ticket, other)));
      const ticket = candidates[next];
      if (!ticket) throw new Error(`Too few different tickets in category ${category}`);

      picked.push(ticket);
      candidates.splice(0, next + 1);
    }
  }
  return picked;
}

/** The dataset repeats some tickets with a few words changed. */
function isNearCopy(a: DatasetTicket, b: DatasetTicket): boolean {
  const wordsOfA = wordsOf(a);
  const wordsOfB = wordsOf(b);
  const shared = [...wordsOfA].filter((word) => wordsOfB.has(word)).length;
  const total = wordsOfA.size + wordsOfB.size - shared;
  return shared / total > NEAR_COPY_SHARE;
}

function wordsOf({ subject, body }: DatasetTicket): Set<string> {
  return new Set(`${subject} ${body}`.toLowerCase().match(/[a-z0-9]+/g));
}

/** Mixes items in an order that looks random but depends only on their IDs and the purpose. */
function shuffle<Item extends { id: string }>(items: Item[], purpose: string): Item[] {
  return items
    .map((item) => ({ item, position: hash(`${purpose}:${item.id}`) }))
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
