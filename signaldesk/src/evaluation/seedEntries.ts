import { CATEGORIES } from "../classifier.js";
import type { Embed, KnowledgeEntry } from "../knowledgeBase.js";
import { type DatasetTicket, textOf } from "./dataset.js";
import { type EvaluationItem, shuffledTicketsOf } from "./evaluationItems.js";
import { meaningOverlapOf, overlapOf, wordsOf } from "./nearCopy.js";

const MAX_PER_CATEGORY = 120;
// Stricter than between evaluation items, because a leak would inflate the results (ADR 0007).
const MAX_WORD_OVERLAP = 0.4;
export const MAX_MEANING_OVERLAP = 0.9;

export interface ComparableText {
  words: Set<string>;
  embedding: number[];
}

// Selects the tickets for the knowledge base. It skips evaluation items, near copies of them, and
// tickets that share most of their words with one already selected. The same tickets always give
// the same result.
export async function selectSeedEntries(
  tickets: DatasetTicket[],
  items: EvaluationItem[],
  embed: Embed,
): Promise<KnowledgeEntry[]> {
  const comparableItems = await makeComparable(items, embed);
  const selected: KnowledgeEntry[] = [];
  const selectedWords: Set<string>[] = [];

  for (const category of CATEGORIES) {
    let count = 0;
    for (const ticket of shuffledTicketsOf(category, tickets)) {
      if (count === MAX_PER_CATEGORY) break;

      const text = textOf(ticket);
      const words = wordsOf(text);
      if (selectedWords.some((other) => overlapOf(words, other) > MAX_WORD_OVERLAP)) continue;

      const embedding = await embed(text);
      if (comparableItems.some((item) => isNearCopy({ words, embedding }, item))) continue;

      const { id, priority } = ticket;
      selected.push({ _id: id, origin: "seed", text, category, priority, embedding });
      selectedWords.push(words);
      count++;
    }
  }
  return selected;
}

interface Copy {
  entry: string;
  item: string;
}

// Finds knowledge base entries that are exact or near copies of an evaluation item.
export async function findNearCopies(
  entries: Pick<KnowledgeEntry, "_id" | "text" | "embedding">[],
  items: EvaluationItem[],
  embed: Embed,
): Promise<{ exact: Copy[]; near: Copy[] }> {
  const comparableItems = await makeComparable(items, embed);
  const exact: Copy[] = [];
  const near: Copy[] = [];

  for (const { _id, text, embedding } of entries) {
    const words = wordsOf(text);
    for (const item of comparableItems) {
      const copy = { entry: _id, item: item.id };
      if (_id === item.id || text === item.text) exact.push(copy);
      else if (isNearCopy({ words, embedding }, item)) near.push(copy);
    }
  }
  return { exact, near };
}

export function isNearCopy(a: ComparableText, b: ComparableText): boolean {
  return (
    overlapOf(a.words, b.words) > MAX_WORD_OVERLAP ||
    meaningOverlapOf(a.embedding, b.embedding) > MAX_MEANING_OVERLAP
  );
}

async function makeComparable(items: EvaluationItem[], embed: Embed) {
  const comparable: (EvaluationItem & ComparableText)[] = [];
  for (const item of items) {
    comparable.push({ ...item, words: wordsOf(item.text), embedding: await embed(item.text) });
  }
  return comparable;
}
