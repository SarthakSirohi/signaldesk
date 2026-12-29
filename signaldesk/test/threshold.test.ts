import { describe, expect, it } from "vitest";
import {
  applyThreshold,
  chooseThreshold,
  likelyRange,
  listThresholds,
  NOT_ANSWERED,
} from "../src/evaluation/threshold.js";

// Items with the same final confidence, of which some are correct.
const items = (finalConfidence: number, correct: number, wrong: number) => [
  ...Array(correct).fill({ finalConfidence, isCorrect: true }),
  ...Array(wrong).fill({ finalConfidence, isCorrect: false }),
];

describe("chooseThreshold", () => {
  it("chooses the lowest threshold at which at least 95% of the accepted items are correct", () => {
    // From 0.9: 60/60. From 0.8: 95/100 = 95%. From 0.6: 100/110 = 91%.
    const results = [...items(0.6, 5, 5), ...items(0.8, 35, 5), ...items(0.9, 60, 0)];

    expect(chooseThreshold(results)).toEqual({
      threshold: 0.8,
      accepted: 100,
      correct: 95,
      wrong: 10,
      caught: 5,
    });
  });

  it("ignores a threshold that accepts too few items to be trusted", () => {
    // From 0.9: 49/49. From 0.5: 49/60 = 82%.
    expect(chooseThreshold([...items(0.5, 0, 11), ...items(0.9, 49, 0)])).toBeUndefined();
  });

  it("chooses nothing when no threshold is accurate enough", () => {
    expect(chooseThreshold(items(0.9, 90, 10))).toBeUndefined();
  });
});

describe("an item without an answer", () => {
  const results = [...items(0.9, 60, 0), ...items(NOT_ANSWERED, 0, 1)];

  it("counts as wrong, and as caught by every threshold", () => {
    expect(applyThreshold(results, 0)).toMatchObject({ accepted: 60, wrong: 1, caught: 1 });
  });

  it("is never offered as a threshold", () => {
    expect(listThresholds(results).map(({ threshold }) => threshold)).toEqual([0.9]);
  });
});

describe("likelyRange", () => {
  it("matches published values of the Wilson interval", () => {
    const [low, high] = likelyRange(81, 263);

    expect(low).toBeCloseTo(0.2553, 3);
    expect(high).toBeCloseTo(0.3662, 3);
  });

  it("stays between 0 and 1, even without any mistake", () => {
    expect(likelyRange(50, 50)[1]).toBe(1);
    expect(likelyRange(50, 50)[0]).toBeGreaterThan(0.9);
    expect(likelyRange(0, 0)).toEqual([0, 1]);
  });
});
