import type { Category, Classification, Priority } from "./classifier.js";

export type ActionType = "slack" | "github_issue";

export interface Rule {
  category: Category | "any";
  priorities: readonly Priority[];
  actions: readonly ActionType[];
}

const RULES: readonly Rule[] = [
  { category: "any", priorities: ["P0"], actions: ["slack", "github_issue"] },
  { category: "outage", priorities: ["P1", "P2", "P3"], actions: ["slack"] },
  { category: "bug", priorities: ["P1", "P2"], actions: ["github_issue"] },
  { category: "auth", priorities: ["P1"], actions: ["slack"] },
  { category: "billing", priorities: ["P1"], actions: ["slack"] },
  { category: "feature_request", priorities: ["P1", "P2", "P3"], actions: ["github_issue"] },
];

/** Every action that a matching rule calls for, once each. Often there is none. */
export function actionsFor(
  { category, priority }: Pick<Classification, "category" | "priority">,
  rules = RULES,
): ActionType[] {
  const matching = rules.filter(
    (rule) =>
      (rule.category === "any" || rule.category === category) && rule.priorities.includes(priority),
  );
  return [...new Set(matching.flatMap(({ actions }) => actions))];
}
