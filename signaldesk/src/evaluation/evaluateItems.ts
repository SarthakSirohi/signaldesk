import type { Classify } from "../classifier.js";
import type { Example } from "../knowledgeBase.js";
import { InvalidReplyError } from "../ollama.js";
import type { EvaluationItem } from "./evaluationItems.js";
import type { SavedResults } from "./results.js";

export interface MethodSteps {
  // Absent for a method without examples.
  findExamples?: (text: string, id: string) => Promise<Example[]>;
  classify: Classify;
}

// Classifies the items that have no result yet, and saves each result as it finishes. An invalid
// reply is saved as a failure. Any other error stops the run, because the LLM or the search did
// not answer and the item can be tried again later.
export async function evaluateItems(
  items: EvaluationItem[],
  saved: SavedResults,
  { findExamples, classify }: MethodSteps,
): Promise<void> {
  for (const { id, text } of withoutResult(items, saved)) {
    const startedAt = performance.now();
    const latencyMs = () => Math.round(performance.now() - startedAt);

    const found = await findExamples?.(text, id);
    const examples = found?.map(({ id, category }) => ({ id, category }));
    try {
      const classification = await classify(text, found);
      await saved.add({ id, latencyMs: latencyMs(), examples, classification });
    } catch (error) {
      if (!(error instanceof InvalidReplyError)) throw error;
      await saved.add({ id, latencyMs: latencyMs(), examples, error: error.message });
    }
  }
}

export function withoutResult(items: EvaluationItem[], saved: SavedResults): EvaluationItem[] {
  return items.filter((item) => !saved.results.some(({ id }) => id === item.id));
}
