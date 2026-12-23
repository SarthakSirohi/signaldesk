import { readFile } from "node:fs/promises";
import { CATEGORIES } from "../classifier.js";
import { readTickets } from "./dataset.js";
import { DATASET_FILE } from "./files.js";

// Shows how many tickets the mapping puts in each category and priority.
// Run it with: npm run dataset:counts
const tickets = readTickets(await readFile(DATASET_FILE, "utf8"));

console.log(`English tickets with a subject: ${tickets.length}`);
console.table(
  Object.fromEntries(
    [...CATEGORIES, undefined].map((category) => {
      const mapped = tickets.filter((ticket) => ticket.category === category);
      const count = (priority: string) =>
        mapped.filter((ticket) => ticket.priority === priority).length;
      return [
        category ?? "(left out)",
        { P1: count("P1"), P2: count("P2"), P3: count("P3"), total: mapped.length },
      ];
    }),
  ),
);
