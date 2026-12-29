import { expect, it } from "vitest";
import { mostCommon, predictFromNeighbours } from "../src/evaluation/neighbours.js";

// A direction of length 1, so that entries with similar angles have similar meanings.
const entry = (degrees: number, category: "billing" | "bug") => {
  const angle = (degrees * Math.PI) / 180;
  return { category, priority: "P2" as const, embedding: [Math.cos(angle), Math.sin(angle)] };
};

it("predicts the most common label of the nearest entries", () => {
  const entries = [entry(0, "bug"), entry(30, "billing"), entry(-30, "billing"), entry(90, "bug")];

  expect(predictFromNeighbours(entries, "category", 2)[0]).toBe("billing");
});

it("ignores near copies, which would give the answer away", () => {
  const entries = [entry(0, "bug"), entry(5, "bug"), entry(40, "billing")];

  expect(predictFromNeighbours(entries, "category", 1)[0]).toBe("billing");
});

it("takes the first of equally common values", () => {
  expect(mostCommon(["b", "a", "a", "b"])).toBe("b");
  expect(mostCommon([])).toBeUndefined();
});
