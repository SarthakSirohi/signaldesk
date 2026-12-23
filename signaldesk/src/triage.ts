import type { Db } from "mongodb";
import type { Classification, Classify } from "./classifier.js";
import { type Assessment, assess } from "./confidence.js";
import { type Embed, type Example, findExamples } from "./knowledgeBase.js";

export interface TriageResult extends Assessment {
  classification: Classification;
  /** In full, best first. The LLM was shown the start of each. */
  examples: Example[];
}

/** Works out what to save on an incident with this text, or rejects when it can't. */
export type Triage = (text: string) => Promise<TriageResult>;

/** Creates a triage that classifies with the help of the most relevant examples. */
export function createTriage(db: Db, embed: Embed, classify: Classify, threshold: number): Triage {
  return async (text) => {
    const examples = await findExamples(db, embed, text);
    const classification = await classify(text, examples);
    return { classification, examples, ...assess(classification, examples, threshold) };
  };
}
