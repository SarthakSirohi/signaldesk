import { CATEGORIES } from "../classifier.js";
import { type DatasetTicket, textOf } from "./dataset.js";
import { type EvaluationItem, type LabelledTicket, shuffle } from "./evaluationItems.js";
import { overlapOf, wordsOf } from "./nearCopy.js";

const MAX_PER_CATEGORY = 120;
/**
 * Two texts are near copies when they share more than this part of all their words (ADR 0007). It
 * is stricter than the rule between evaluation items, because a leak would inflate the results.
 */
const NEAR_COPY_SHARE = 0.45;

/**
 * Selects the tickets for the knowledge base. It skips evaluation items, near copies of them, and
 * near copies of tickets that are already selected. The same tickets always give the same result.
 */
export function selectSeedTickets(
  tickets: DatasetTicket[],
  items: EvaluationItem[],
): LabelledTicket[] {
  const taken = items.map(({ text }) => wordsOf(text));

  return CATEGORIES.flatMap((category) => {
    const selected: LabelledTicket[] = [];
    const candidates = shuffle(
      tickets.filter((ticket): ticket is LabelledTicket => ticket.category === category),
    );
    for (const ticket of candidates) {
      if (selected.length === MAX_PER_CATEGORY) break;

      const words = wordsOf(textOf(ticket));
      if (taken.some((other) => overlapOf(words, other) > NEAR_COPY_SHARE)) continue;

      selected.push(ticket);
      taken.push(words);
    }
    return selected;
  });
}

interface Overlap {
  entry: string;
  item: string;
}

/** Finds knowledge base entries that are exact or near copies of an evaluation item. */
export function findOverlaps(
  entries: { id: string; text: string }[],
  items: EvaluationItem[],
): { exact: Overlap[]; near: Overlap[] } {
  const exact: Overlap[] = [];
  const near: Overlap[] = [];

  for (const entry of entries) {
    const words = wordsOf(entry.text);
    for (const item of items) {
      const overlap = { entry: entry.id, item: item.id };
      if (entry.id === item.id || entry.text === item.text) exact.push(overlap);
      else if (overlapOf(words, wordsOf(item.text)) > NEAR_COPY_SHARE) near.push(overlap);
    }
  }
  return { exact, near };
}
