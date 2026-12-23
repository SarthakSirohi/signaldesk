import { expect, it } from "vitest";
import { fuseRankings } from "../src/rankFusion.js";

const ranking = (...ids: string[]) => ids.map((_id) => ({ _id }));
const idsOf = (results: { _id: string }[]) => results.map(({ _id }) => _id);

it("puts a result found by both searches above one that is first in only one", () => {
  // both: 1/62 + 1/62 = 0.032, first: 1/61 = 0.016
  const fused = fuseRankings([ranking("first", "both"), ranking("other", "both")], 5);

  expect(idsOf(fused)).toEqual(["both", "first", "other"]);
});

it("prefers better ranks among results found by both searches", () => {
  // a: 1/61 + 1/62, b: 1/62 + 1/63, c: 1/63 + 1/61
  const fused = fuseRankings([ranking("a", "b", "c"), ranking("c", "a", "b")], 5);

  expect(idsOf(fused)).toEqual(["a", "c", "b"]);
});

it("keeps only the best results, each once", () => {
  const fused = fuseRankings([ranking("a", "b", "c"), ranking("a", "b", "d")], 2);

  expect(idsOf(fused)).toEqual(["a", "b"]);
});

it("works when one or both searches find nothing", () => {
  expect(idsOf(fuseRankings([ranking("a", "b"), []], 5))).toEqual(["a", "b"]);
  expect(fuseRankings([[], []], 5)).toEqual([]);
});
