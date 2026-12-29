import { createHash } from "node:crypto";
import { CATEGORIES, type Category, type Priority } from "../classifier.js";
import { type DatasetTicket, textOf } from "./dataset.js";
import { overlapOf, wordsOf } from "./nearCopy.js";

const TUNING_TICKETS = 35;
const TOTAL_TICKETS = 105;
// Two tickets are near copies when they share more than this part of all their words.
const NEAR_COPY_SHARE = 0.6;

export interface EvaluationItem {
  id: string;
  // Tuning items are for trying out changes, and test items for the final comparison of methods.
  // Calibration items choose the threshold, and holdout items show what it does (reviewItems.ts).
  split: "tuning" | "test" | "calibration" | "holdout";
  text: string;
  // The right answers, mapped from the dataset's own labels (ADR 0008).
  category: Category;
  priority: Priority;
}

type LabelledTicket = DatasetTicket & { category: Category };

// Selects the 105 evaluation items. The same tickets always give the same items.
export function selectItems(tickets: DatasetTicket[]): EvaluationItem[] {
  return pickEvenly(tickets).map((ticket, index) => ({
    id: ticket.id,
    split: index < TUNING_TICKETS ? "tuning" : "test",
    text: textOf(ticket),
    category: ticket.category,
    priority: ticket.priority,
  }));
}

// Takes one ticket from each category in turn, so any part of the result is evenly spread.
function pickEvenly(tickets: DatasetTicket[]): LabelledTicket[] {
  const waiting = CATEGORIES.map((category) => ({
    category,
    tickets: shuffledTicketsOf(category, tickets),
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

// The dataset repeats some tickets with a few words changed.
function isNearCopy(a: DatasetTicket, b: DatasetTicket): boolean {
  return overlapOf(wordsOf(textOf(a)), wordsOf(textOf(b))) > NEAR_COPY_SHARE;
}

// The tickets of one category, in an order that is always the same.
export function shuffledTicketsOf(category: Category, tickets: DatasetTicket[]): LabelledTicket[] {
  return shuffle(
    tickets.filter((ticket): ticket is LabelledTicket => ticket.category === category),
  );
}

// Mixes items in an order that looks random but depends only on their IDs.
function shuffle<Item extends { id: string }>(items: Item[]): Item[] {
  return items
    .map((item) => ({ item, position: hash(item.id) }))
    .sort((a, b) => (a.position < b.position ? -1 : 1))
    .map(({ item }) => item);
}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
