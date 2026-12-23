import { assess } from "../confidence.js";
import { percent, showSetup } from "./report.js";
import { runMethods } from "./runMethods.js";
import { chooseThreshold, listThresholds, MIN_ACCEPTED, TARGET_ACCURACY } from "./threshold.js";

// Chooses the threshold with the threshold items, using the same method as real incidents.
// Run it again to continue an interrupted run. Run it with: npm run threshold
const { items, finished } = await runMethods("threshold", [
  { name: "hybrid RAG", file: "threshold-hybrid-rag.jsonl", search: "hybrid" },
]);

const results = finished.flatMap((saved) => saved.results);
const assessed = results.flatMap(({ id, classification, examples = [] }) => {
  // A failed item has no final confidence, so no threshold can accept it.
  if (!classification) return [];
  const item = items.find((candidate) => candidate.id === id);
  // Any threshold gives the same final confidence.
  const { finalConfidence } = assess(classification, examples, 0);
  return [{ finalConfidence, isCorrect: item?.category === classification.category }];
});

const choice = chooseThreshold(assessed);
console.log(`\nAll ${items.length} threshold items, ${items.length - assessed.length} failed`);
console.table(
  listThresholds(assessed).map(({ threshold, accepted, correct }) => ({
    Threshold: threshold,
    "Auto-accepted": `${accepted} (${percent(accepted / items.length)})`,
    "Correct among them": `${correct} (${percent(correct / accepted)})`,
    Chosen: threshold === choice.threshold ? "<--" : "",
  })),
);
const target = `${percent(TARGET_ACCURACY)} correct with at least ${MIN_ACCEPTED} accepted`;
console.log(
  choice.meetsTarget
    ? `This is the lowest threshold that reaches ${target}.`
    : `NO THRESHOLD reached ${target}. This is the most accurate one.`,
);
console.log(`Use it with: THRESHOLD=${choice.threshold}`);
showSetup(finished);
console.log(`
- "Correct" means the dataset's own category, and some of its labels are wrong (ADR 0008).
- ${items.length} items give only a rough threshold: one item is ${percent(1 / items.length)}.`);
