import type { KnowledgeEntry } from "../knowledgeBase.js";
import type { EvaluationItem } from "./evaluationItems.js";
import { wordsOf } from "./nearCopy.js";
import { isNearCopy } from "./seedEntries.js";
import { CATEGORIES } from "../classifier.js";

// In each half. Auth has only 45 seed entries, so it gets fewer.
const MAX_PER_CATEGORY = 30;

// Selects the tickets that the review check is chosen and measured with. The dataset has too few
// other labelled tickets, so these are seed entries, and each is hidden from its own search (see
// hiddenFor). One half chooses the threshold, and the other shows what that threshold does.
export function selectReviewItems(entries: KnowledgeEntry[]): EvaluationItem[] {
  return CATEGORIES.flatMap((category) => {
    // Sorted, because the database promises no order. The IDs say nothing about how hard one is.
    const ofCategory = entries
      .filter((entry) => entry.category === category)
      .sort((a, b) => (a._id < b._id ? -1 : 1));
    const perHalf = Math.min(MAX_PER_CATEGORY, Math.floor(ofCategory.length / 2));

    return ofCategory.slice(0, perHalf * 2).map(({ _id, text, priority }, index) => ({
      id: _id,
      split: index % 2 === 0 ? ("calibration" as const) : ("holdout" as const),
      text,
      category,
      priority,
    }));
  });
}

// The entries that a review item must not find: itself and its near copies, as in ADR 0007.
export function hiddenFor(id: string, entries: KnowledgeEntry[]): string[] {
  const item = entries.find(({ _id }) => _id === id);
  if (!item) return [];
  const comparable = { words: wordsOf(item.text), embedding: item.embedding };
  return entries
    .filter(
      ({ _id, text, embedding }) =>
        _id === id || isNearCopy(comparable, { words: wordsOf(text), embedding }),
    )
    .map(({ _id }) => _id);
}
