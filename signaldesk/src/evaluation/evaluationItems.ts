import { createHash } from "node:crypto";
import { CATEGORIES, type Category, type Priority } from "../classifier.js";
import type { DatasetTicket } from "./dataset.js";

const THRESHOLD_TICKETS = 35;
const TOTAL_TICKETS = 105;
/** Two tickets are near copies when they share more than this part of all their words. */
const NEAR_COPY_SHARE = 0.6;

export interface EvaluationItem {
  id: string;
  /** Threshold items choose the threshold. Test items are kept for the final comparison. */
  split: "threshold" | "test";
  text: string;
  /** The right answers, mapped from the dataset's own labels (ADR 0008). */
  category: Category;
  priority: Priority;
}

type LabelledTicket = DatasetTicket & { category: Category };

/** Selects the 105 evaluation items. The same tickets always give the same items. */
export function selectItems(tickets: DatasetTicket[]): EvaluationItem[] {
  return pickEvenly(tickets).map(({ id, subject, body, category, priority }, index) => ({
    id,
    split: index < THRESHOLD_TICKETS ? "threshold" : "test",
    text: `${subject}\n\n${body}`,
    category,
    priority,
  }));
}

/** Takes one ticket from each category in turn, so any part of the result is evenly spread. */
function pickEvenly(tickets: DatasetTicket[]): LabelledTicket[] {
  const waiting = CATEGORIES.map((category) => ({
    category,
    tickets: shuffle(
      tickets.filter((ticket): ticket is LabelledTicket => ticket.category === category),
    ),
  }));
  const picked: LabelledTicket[] = [];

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

/** Mixes items in an order that looks random but depends only on their IDs. */
function shuffle<Item extends { id: string }>(items: Item[]): Item[] {
  return items
    .map((item) => ({ item, position: hash(item.id) }))
    .sort((a, b) => (a.position < b.position ? -1 : 1))
    .map(({ item }) => item);
}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
