import { describe, expect, it } from "vitest";
import type { Category } from "../src/classifier.js";
import { assess } from "../src/confidence.js";

const examples = (...categories: Category[]) => categories.map((category) => ({ category }));
const billing = (llmConfidence: number) => ({ category: "billing" as const, llmConfidence });

describe("assess", () => {
  it("averages LLM confidence with the share of the 5 examples that agree", () => {
    const similar = examples("billing", "bug", "billing", "billing", "billing");

    expect(assess(billing(0.9), similar, 0.7)).toEqual({
      agreement: 0.8,
      finalConfidence: 0.85,
      needsReview: false,
    });
  });

  it("asks for a review when the LLM is sure but the examples disagree", () => {
    const similar = examples("bug", "bug", "billing", "auth", "outage");

    expect(assess(billing(0.98), similar, 0.7)).toEqual({
      agreement: 0.2,
      finalConfidence: 0.59,
      needsReview: true,
    });
  });

  it("accepts a final confidence that equals the threshold", () => {
    const similar = examples("billing", "billing", "billing", "bug", "bug");

    expect(assess(billing(0.8), similar, 0.7)).toMatchObject({ needsReview: false });
    expect(assess(billing(0.8), similar, 0.71)).toMatchObject({ needsReview: true });
  });

  it("counts a missing example as one that does not agree", () => {
    expect(assess(billing(1), examples("billing"), 0.7)).toMatchObject({
      agreement: 0.2,
      finalConfidence: 0.6,
    });
    expect(assess(billing(1), [], 0.7)).toEqual({
      agreement: 0,
      finalConfidence: 0.5,
      needsReview: true,
    });
  });

  it("does not round up to the threshold", () => {
    const similar = examples("billing", "bug", "bug", "bug", "bug");

    expect(assess(billing(0.97), similar, 0.59)).toEqual({
      agreement: 0.2,
      finalConfidence: 0.585,
      needsReview: true,
    });
  });

  it("is not affected by the inexact sums of decimal numbers", () => {
    const similar = examples("billing", "bug", "bug", "bug", "bug");

    // In JavaScript, 0.1 + 0.2 is 0.30000000000000004.
    expect(assess(billing(0.1), similar, 0.15)).toMatchObject({
      finalConfidence: 0.15,
      needsReview: false,
    });
  });
});
