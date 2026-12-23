import type { Classify } from "../classifier.js";
import { InvalidReplyError } from "../ollama.js";
import type { EvaluationItem } from "./evaluationItems.js";
import type { SavedResults } from "./results.js";

/**
 * Classifies the items that have no result yet, and saves each result as it finishes. An invalid
 * reply is saved as a failure. Any other error stops the run, because the LLM did not answer and
 * the item can be tried again later.
 */
export async function evaluateItems(
  items: EvaluationItem[],
  saved: SavedResults,
  classify: Classify,
): Promise<void> {
  for (const { id, text } of withoutResult(items, saved)) {
    const startedAt = performance.now();
    const latencyMs = () => Math.round(performance.now() - startedAt);

    try {
      const classification = await classify(text);
      await saved.add({ id, latencyMs: latencyMs(), classification });
    } catch (error) {
      if (!(error instanceof InvalidReplyError)) throw error;
      await saved.add({ id, latencyMs: latencyMs(), error: error.message });
    }
  }
}

export function withoutResult(items: EvaluationItem[], saved: SavedResults): EvaluationItem[] {
  return items.filter((item) => !saved.results.some(({ id }) => id === item.id));
}
