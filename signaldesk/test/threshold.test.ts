import { expect, it } from "vitest";
import { chooseThreshold } from "../src/evaluation/threshold.js";

/** Items with the same final confidence, of which some are correct. */
const items = (finalConfidence: number, correct: number, wrong: number) => [
  ...Array(correct).fill({ finalConfidence, isCorrect: true }),
  ...Array(wrong).fill({ finalConfidence, isCorrect: false }),
];

it("chooses the lowest threshold at which at least 85% of the accepted items are correct", () => {
  // From 0.9: 11/11. From 0.8: 17/20 = 85%. From 0.6: 18/25 = 72%.
  const results = [...items(0.6, 1, 4), ...items(0.8, 6, 3), ...items(0.9, 11, 0)];

  expect(chooseThreshold(results)).toEqual({
    threshold: 0.8,
    accepted: 20,
    correct: 17,
    meetsTarget: true,
  });
});

it("can choose a low threshold even when a higher one misses the target", () => {
  // From 0.9: 8/10 = 80%. From 0.7: 18/20 = 90%.
  expect(chooseThreshold([...items(0.7, 10, 0), ...items(0.9, 8, 2)])).toMatchObject({
    threshold: 0.7,
    meetsTarget: true,
  });
});

it("ignores a threshold that accepts fewer than 10 items", () => {
  // From 0.9: 9/9, but too few. From 0.5: 10/20 = 50%.
  expect(chooseThreshold([...items(0.5, 1, 10), ...items(0.9, 9, 0)])).toEqual({
    threshold: 0.5,
    accepted: 20,
    correct: 10,
    meetsTarget: false,
  });
});

it("falls back to the most accurate threshold when none reaches 85%", () => {
  // From 0.9: 7/10 = 70%. From 0.8: 16/20 = 80%. From 0.6: 16/25 = 64%.
  const results = [...items(0.6, 0, 5), ...items(0.8, 9, 1), ...items(0.9, 7, 3)];

  expect(chooseThreshold(results)).toEqual({
    threshold: 0.8,
    accepted: 20,
    correct: 16,
    meetsTarget: false,
  });
});

it("prefers the lower of two equally accurate thresholds, because it needs fewer reviews", () => {
  expect(chooseThreshold([...items(0.6, 8, 2), ...items(0.9, 8, 2)])).toMatchObject({
    threshold: 0.6,
    accepted: 20,
  });
});

it("refuses to choose from fewer than 10 items", () => {
  expect(() => chooseThreshold(items(0.9, 9, 0))).toThrow(/at least 10/);
});
