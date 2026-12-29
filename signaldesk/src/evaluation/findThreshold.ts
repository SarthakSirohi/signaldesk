import { assess } from "../confidence.js";
import type { EvaluationItem } from "./evaluationItems.js";
import { percent, showSetup } from "./report.js";
import type { ItemResult } from "./results.js";
import { type FinishedRun, runMethods } from "./runMethods.js";
import {
  applyThreshold,
  type AssessedItem,
  chooseThreshold,
  likelyRange,
  listThresholds,
  MIN_ACCEPTED,
  NOT_ANSWERED,
  TARGET_ACCURACY,
  type ThresholdResult,
} from "./threshold.js";

// Chooses the threshold with the calibration items, then shows what it does to the holdout items,
// which played no part in the choice. Uses the same method as real incidents. Takes about 40
// minutes. Run it again to continue an interrupted run. Run it with: npm run threshold
const run = (split: "calibration" | "holdout") =>
  runMethods(split, [{ name: "hybrid RAG", file: `${split}-hybrid-rag.jsonl`, search: "hybrid" }]);

const calibration = await run("calibration");
const calibrationItems = assessAll(calibration);
const choice = chooseThreshold(calibrationItems);

console.log(`\nChoosing: ${calibrationItems.length} calibration items`);
console.table(
  listThresholds(calibrationItems).map((result) => ({
    ...describe(result, calibrationItems.length),
    Chosen: result.threshold === choice?.threshold ? "<--" : "",
  })),
);
const target = `${percent(TARGET_ACCURACY)} correct with at least ${MIN_ACCEPTED} accepted`;
if (!choice) throw new Error(`No threshold reached ${target}`);
console.log(`${choice.threshold} is the lowest threshold that reaches ${target}.`);

const holdout = await run("holdout");
const holdoutItems = assessAll(holdout);
const result = applyThreshold(holdoutItems, choice.threshold);
const [low, high] = likelyRange(result.correct, result.accepted);

console.log(`\nMeasuring: ${holdoutItems.length} holdout items, with the threshold chosen above`);
console.table([describe(result, holdoutItems.length)]);
console.log(`Likely range of "Correct among them": ${percent(low)} to ${percent(high)} (95% Wilson interval)`);
showSetup(holdout.finished);
console.log(`
- Use it with: THRESHOLD=${choice.threshold}
- "Correct" means the dataset's own category, and some of its labels are wrong (ADR 0008).
- All items are seed entries, each hidden from its own search together with its near copies.`);

function assessAll({ items, finished }: FinishedRun): AssessedItem[] {
  const results = finished.flatMap((saved) => saved.results);
  return items.map((item) => assessItem(item, results.find(({ id }) => id === item.id)));
}

// A failed item is never accepted, so it counts as wrong and caught: a person gets to see it.
function assessItem(item: EvaluationItem, result?: ItemResult): AssessedItem {
  if (!result?.classification) return { finalConfidence: NOT_ANSWERED, isCorrect: false };
  // Any threshold gives the same final confidence.
  const { finalConfidence } = assess(result.classification, result.examples ?? [], 0);
  return { finalConfidence, isCorrect: result.classification.category === item.category };
}

function describe({ threshold, accepted, correct, wrong, caught }: ThresholdResult, total: number) {
  return {
    Threshold: threshold,
    "Accepted without review": `${accepted} (${percent(accepted / total)})`,
    "Correct among them": `${correct} (${percent(correct / accepted)})`,
    "Wrong answers caught": `${caught} of ${wrong}`,
  };
}
