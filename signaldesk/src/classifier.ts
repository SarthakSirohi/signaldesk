import { setTimeout as sleep } from "node:timers/promises";

export const CATEGORIES = ["billing", "auth", "bug", "outage", "feature_request", "other"] as const;
export type Category = (typeof CATEGORIES)[number];
export const PRIORITIES = ["P0", "P1", "P2", "P3"] as const;
export type Priority = (typeof PRIORITIES)[number];

export interface Classification {
  category: Category;
  priority: Priority;
  llmConfidence: number;
  reason: string;
}

/** Classifies an incident's text, or rejects when it can't. */
export type Classify = (text: string) => Promise<Classification>;

/**
 * Stands in for the LLM until issue #8. It takes about as long as a real call, and fails when the
 * text contains "simulate failure", so that crashes and retries can be tried out.
 */
export const fakeClassify: Classify = async (text) => {
  await sleep(4000);
  if (text.includes("simulate failure")) throw new Error("Simulated classifier failure");

  return { category: "other", priority: "P3", llmConfidence: 0, reason: "Fake classification" };
};
