import { expect, it } from "vitest";
import type { Category } from "../src/classifier.js";
import type { EvaluationItem } from "../src/evaluation/evaluationItems.js";
import type { ItemResult } from "../src/evaluation/results.js";
import { calculateScores } from "../src/evaluation/scores.js";

const item = (id: string, category: Category): EvaluationItem => ({
  id,
  split: "test",
  text: "Any text",
  category,
  priority: "P2",
});
const answer = (
  id: string,
  category: Category,
  priority: "P1" | "P2",
  latencyMs: number,
): ItemResult => ({
  id,
  latencyMs,
  classification: { category, priority, llmConfidence: 0.9, reason: "Any reason" },
});

it("scores categories and priorities, and averages the latency", () => {
  const items = [item("1", "billing"), item("2", "billing"), item("3", "auth"), item("4", "auth")];
  const results = [
    answer("1", "billing", "P2", 1000),
    answer("2", "auth", "P1", 2000),
    answer("3", "auth", "P1", 3000),
    answer("4", "auth", "P1", 6000),
  ];

  const scores = calculateScores(items, results);

  expect(scores).toMatchObject({ failed: 0, accuracy: 0.75, priorityAccuracy: 0.25 });
  expect(scores.averageLatencyMs).toBe(3000);
  // F1 is 2/3 for billing and 4/5 for auth.
  expect(scores.macroF1).toBeCloseTo(11 / 15);
});

it("gives a category that is only ever answered wrongly an F1 of 0", () => {
  const scores = calculateScores(
    [item("1", "billing"), item("2", "billing")],
    [answer("1", "billing", "P2", 1000), answer("2", "bug", "P2", 1000)],
  );

  // F1 is 2/3 for billing and 0 for bug.
  expect(scores.macroF1).toBeCloseTo(1 / 3);
});

it("counts a failed item as wrong, but leaves it out of the latency", () => {
  const scores = calculateScores(
    [item("1", "billing"), item("2", "auth")],
    [answer("1", "billing", "P2", 1000), { id: "2", latencyMs: 120_000, error: "Timed out" }],
  );

  expect(scores).toEqual({
    failed: 1,
    accuracy: 0.5,
    macroF1: 0.5,
    priorityAccuracy: 0.5,
    averageLatencyMs: 1000,
  });
});

it("refuses to score an item that has no result", () => {
  expect(() => calculateScores([item("1", "billing")], [])).toThrow(/no result for 1/i);
});

it("averages the share of the 5 examples that have the item's category, even for a failed item", () => {
  const items = [item("1", "billing"), item("2", "auth"), item("3", "auth")];
  const examples = (...categories: Category[]) =>
    categories.map((category, index) => ({ id: `ticket-${index}`, category }));
  const results: ItemResult[] = [
    { ...answer("1", "bug", "P2", 1), examples: examples("billing", "billing", "bug", "auth", "bug") },
    { id: "2", latencyMs: 1, error: "Invalid", examples: examples("auth", "auth", "auth", "auth", "auth") },
    // A search that found only one entry has missed the other four.
    { ...answer("3", "auth", "P2", 1), examples: examples("auth") },
  ];

  // (2/5 + 5/5 + 1/5) / 3
  expect(calculateScores(items, results).recallAt5).toBeCloseTo(1.6 / 3);
});

it("has no Recall@5 for a method without examples", () => {
  const scores = calculateScores([item("1", "bug")], [answer("1", "bug", "P2", 1)]);

  expect(scores.recallAt5).toBeUndefined();
});
