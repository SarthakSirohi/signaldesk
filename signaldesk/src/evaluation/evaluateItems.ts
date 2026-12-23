import type { Classify } from "../classifier.js";
import type { EvaluationItem } from "./evaluationItems.js";
import type { ItemResult, SavedResults } from "./results.js";

/**
 * Classifies the items that have no result yet, and saves each result as it finishes. When a call
 * fails because the LLM is unavailable, it stops, so that the item can be tried again later.
 */
export async function evaluateItems(
  items: EvaluationItem[],
  saved: SavedResults,
  classify: Classify,
  checkLlm: () => Promise<void>,
): Promise<void> {
  for (const { id, text } of withoutResult(items, saved)) {
    const startedAt = performance.now();
    const latencyMs = () => Math.round(performance.now() - startedAt);

    let result: ItemResult;
    try {
      const classification = await classify(text);
      result = { id, latencyMs: latencyMs(), classification };
    } catch (error) {
      result = { id, latencyMs: latencyMs(), error: String((error as Error).message) };
      await checkLlm();
    }
    await saved.add(result);
  }
}

export function withoutResult(items: EvaluationItem[], saved: SavedResults): EvaluationItem[] {
  return items.filter((item) => !saved.results.some(({ id }) => id === item.id));
}
