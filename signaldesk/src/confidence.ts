import type { Category, Classification } from "./classifier.js";
import { EXAMPLE_COUNT } from "./knowledgeBase.js";

export interface Assessment {
  /** The share of the 5 examples with the same category. A missing example does not agree. */
  agreement: number;
  /** The average of LLM confidence and agreement, without the tiny error of decimal sums. */
  finalConfidence: number;
  /** Whether the final confidence is below the threshold, so that a human must decide. */
  needsReview: boolean;
}

/** Works out how certain a classification is, and whether that is enough to go on without a human. */
export function assess(
  { category, llmConfidence }: Pick<Classification, "category" | "llmConfidence">,
  examples: { category: Category }[],
  threshold: number,
): Assessment {
  const agreeing = examples.filter((example) => example.category === category).length;
  const agreement = agreeing / EXAMPLE_COUNT;
  const finalConfidence = Number(((llmConfidence + agreement) / 2).toFixed(6));

  return { agreement, finalConfidence, needsReview: finalConfidence < threshold };
}
