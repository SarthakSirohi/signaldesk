import { CATEGORIES } from "../classifier.js";
import { EXAMPLE_COUNT } from "../knowledgeBase.js";
import type { EvaluationItem } from "./evaluationItems.js";
import type { ItemResult } from "./results.js";

export interface Scores {
  failed: number;
  /** The share of items given the right category. A failed item counts as wrong. */
  accuracy: number;
  /** The plain average of each category's F1, so that every category counts equally. */
  macroF1: number;
  priorityAccuracy: number;
  /** Over the items that did not fail. Undefined when all of them failed. */
  averageLatencyMs: number | undefined;
  /**
   * For each item, the number of its 5 examples that have the item's category, divided by 5. Then
   * the average over all items. Every category has more than 5 entries, so 5 out of 5 is always
   * possible. This is the same as precision@5. Undefined for a method without examples.
   */
  recallAt5: number | undefined;
}

/** Compares each item's result with its labels. */
export function calculateScores(items: EvaluationItem[], results: ItemResult[]): Scores {
  const scored = items.map(({ id, category, priority }) => {
    const result = results.find((candidate) => candidate.id === id);
    if (!result) throw new Error(`There is no result for ${id}`);
    const { latencyMs, examples, classification: answer } = result;
    return { category, priority, latencyMs, examples, answer };
  });
  const share = (count: number) => count / scored.length;

  // A category that is neither a label nor an answer has no F1. This only happens in partial runs.
  const f1Scores = CATEGORIES.flatMap((category) => {
    const labelled = scored.filter((item) => item.category === category);
    const answered = scored.filter((item) => item.answer?.category === category);
    const correct = labelled.filter((item) => item.answer?.category === category);
    const total = labelled.length + answered.length;
    return total === 0 ? [] : [(2 * correct.length) / total];
  });
  const succeeded = scored.filter(({ answer }) => answer);

  return {
    failed: scored.length - succeeded.length,
    accuracy: share(scored.filter((item) => item.answer?.category === item.category).length),
    macroF1: average(f1Scores) ?? 0,
    priorityAccuracy: share(scored.filter((item) => item.answer?.priority === item.priority).length),
    averageLatencyMs: average(succeeded.map(({ latencyMs }) => latencyMs)),
    recallAt5: average(
      scored.flatMap(({ category, examples }) =>
        examples ? [examples.filter((example) => example.category === category).length / EXAMPLE_COUNT] : [],
      ),
    ),
  };
}

function average(numbers: number[]): number | undefined {
  if (numbers.length === 0) return undefined;
  return numbers.reduce((sum, number) => sum + number, 0) / numbers.length;
}
