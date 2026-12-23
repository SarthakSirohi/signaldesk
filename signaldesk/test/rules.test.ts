import { describe, expect, it } from "vitest";
import { CATEGORIES, PRIORITIES } from "../src/classifier.js";
import { actionsFor } from "../src/rules.js";

describe("actionsFor", () => {
  // The whole table from the spec, written out by hand.
  const SLACK = ["slack"];
  const ISSUE = ["github_issue"];
  const BOTH = ["slack", "github_issue"];
  const expected = {
    billing: { P0: BOTH, P1: SLACK, P2: [], P3: [] },
    auth: { P0: BOTH, P1: SLACK, P2: [], P3: [] },
    bug: { P0: BOTH, P1: ISSUE, P2: ISSUE, P3: [] },
    outage: { P0: BOTH, P1: SLACK, P2: SLACK, P3: SLACK },
    feature_request: { P0: BOTH, P1: ISSUE, P2: ISSUE, P3: ISSUE },
    other: { P0: BOTH, P1: [], P2: [], P3: [] },
  };
  const combinations = CATEGORIES.flatMap((category) =>
    PRIORITIES.map((priority) => ({ category, priority })),
  );

  it.each(combinations)("follows the table for $category $priority", ({ category, priority }) => {
    expect(actionsFor({ category, priority })).toEqual(expected[category][priority]);
  });

  it("applies every matching rule and merges duplicate actions", () => {
    const rules = [
      { category: "any", priorities: ["P0"], actions: ["slack"] },
      { category: "bug", priorities: ["P0", "P1"], actions: ["slack", "github_issue"] },
      { category: "outage", priorities: ["P0"], actions: ["github_issue"] },
    ] as const;

    expect(actionsFor({ category: "bug", priority: "P0" }, rules)).toEqual([
      "slack",
      "github_issue",
    ]);
  });
});
