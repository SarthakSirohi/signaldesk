import { CATEGORIES, type Priority } from "../classifier.js";
import { readTickets } from "./dataset.js";
import { type EvaluationItem, selectItems } from "./evaluationItems.js";
import { readDataset } from "./files.js";

// Shows how many tickets the mapping puts in each category and priority, and which are evaluated.
// Run it with: npm run dataset:counts
const tickets = readTickets(await readDataset());

console.log(`English tickets with a subject: ${tickets.length}`);
console.table(
  Object.fromEntries(
    [...CATEGORIES, undefined].map((category) => {
      const mapped = tickets.filter((ticket) => ticket.category === category);
      const count = (priority: Priority) =>
        mapped.filter((ticket) => ticket.priority === priority).length;
      return [
        category ?? "(left out)",
        { P1: count("P1"), P2: count("P2"), P3: count("P3"), total: mapped.length },
      ];
    }),
  ),
);

const items = selectItems(tickets);
const countItems = (category: string, split: EvaluationItem["split"]) =>
  items.filter((item) => item.category === category && item.split === split).length;

console.log(`Evaluation items: ${items.length}`);
console.table(
  Object.fromEntries(
    CATEGORIES.map((category) => [
      category,
      { threshold: countItems(category, "threshold"), test: countItems(category, "test") },
    ]),
  ),
);
