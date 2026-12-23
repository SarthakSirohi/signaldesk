import { parseArgs } from "node:util";
import { z } from "zod";
import { RESULTS_FOLDER } from "./files.js";
import { percent, showSetup } from "./report.js";
import { type Method, runMethods } from "./runMethods.js";
import { calculateScores } from "./scores.js";

// Compares the four methods on the test items. Run it again to continue an interrupted run.
// Run it with: npm run evaluate, or: npm run evaluate -- --limit 5
const { values } = parseArgs({ options: { limit: { type: "string" } } });
const limit = z.coerce.number().int().min(1).optional().parse(values.limit);

const METHODS: Method[] = [
  { name: "LLM only", file: "llm-only.jsonl" },
  { name: "vector RAG", file: "vector-rag.jsonl", search: "vector" },
  { name: "keyword RAG", file: "keyword-rag.jsonl", search: "keyword" },
  { name: "hybrid RAG", file: "hybrid-rag.jsonl", search: "hybrid" },
];
const { items, splitSize, finished } = await runMethods("test", METHODS, limit);

const rows = finished.map(({ run, results }) => {
  const scores = calculateScores(items, results);
  const latency = scores.averageLatencyMs;
  return [
    run.method,
    {
      Accuracy: percent(scores.accuracy),
      "Macro-F1": percent(scores.macroF1),
      "Priority accuracy": percent(scores.priorityAccuracy),
      "Recall@5": scores.recallAt5 === undefined ? "n/a" : percent(scores.recallAt5),
      "Average latency": latency === undefined ? "unknown" : `${(latency / 1000).toFixed(1)} s`,
      Failed: scores.failed,
    },
  ];
});

console.log(
  items.length < splitSize
    ? `\nPARTIAL RESULT: only ${items.length} of ${splitSize} test items`
    : `\nAll ${splitSize} test items`,
);
console.table(Object.fromEntries(rows));
for (const { run, results } of finished) {
  for (const { id, error } of results) {
    if (error && items.some((item) => item.id === id)) {
      console.log(`Failed: ${run.method}, ${id}: ${error}`);
    }
  }
}
showSetup(finished);
console.log(`
- Scores show agreement with the dataset's own labels, some of which are wrong (ADR 0008).
- ${items.length} items can't separate methods with similar scores: one item is ${percent(1 / items.length)}.
- Failed items count as wrong, and are left out of the average latency.
- Recall@5 is the number of an item's 5 examples that have its category, divided by 5, averaged over the items.
  With 5 examples and more than 5 entries per category, this is the same as precision@5.
- Results are saved in ${RESULTS_FOLDER}`);
