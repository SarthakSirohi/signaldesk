import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpus, totalmem } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";
import { classificationRequest, createClassifier } from "../classifier.js";
import { checkOllama, InvalidReplyError } from "../ollama.js";
import { readTickets } from "./dataset.js";
import { evaluateItems, withoutResult } from "./evaluateItems.js";
import { selectItems } from "./evaluationItems.js";
import { readDataset } from "./files.js";
import { openResults } from "./results.js";
import { calculateScores } from "./scores.js";

// Scores the LLM-only method on the test items. Run it again to continue an interrupted run.
// Run it with: npm run evaluate, or: npm run evaluate -- --limit 5
const { values } = parseArgs({ options: { limit: { type: "string" } } });
const limit = z.coerce.number().int().min(1).optional().parse(values.limit);

const config = {
  ollamaUrl: process.env.OLLAMA_URL ?? "http://127.0.0.1:11434",
  ollamaModel: process.env.OLLAMA_MODEL ?? "qwen3:4b-instruct",
};
const file = fileURLToPath(new URL("../../data/results/llm-only.jsonl", import.meta.url));

const testItems = selectItems(readTickets(await readDataset())).filter(
  ({ split }) => split === "test",
);
const items = testItems.slice(0, limit);

const modelDigest = await checkOllama(config);
// Long enough to be shortened, so that a new length limit changes the hash too.
const sampleRequest = classificationRequest(config, "x".repeat(100_000));
const saved = await openResults(file, {
  method: "LLM only",
  model: config.ollamaModel,
  requestHash: hash([modelDigest, sampleRequest]),
  itemsHash: hash(testItems),
  hardware: {
    cpu: cpus()[0]?.model.trim() ?? "unknown",
    ramGib: Math.round(totalmem() / 1024 ** 3),
    gpu: readGpu(),
  },
});

const remaining = withoutResult(items, saved);
if (remaining.length > 0) {
  console.log(`${items.length - remaining.length} of ${items.length} items are already done`);
  const classify = createClassifier(config);
  // The first call also loads the model, so it is not counted in the latency.
  try {
    await classify("Warm-up: the printer on the second floor is out of paper.");
  } catch (error) {
    // Even an invalid reply has warmed up the model.
    if (!(error instanceof InvalidReplyError)) throw error;
  }
  await evaluateItems(items, saved, classify);
}

const scores = calculateScores(items, saved.results);
const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
const latency = scores.averageLatencyMs;

if (items.length < testItems.length) {
  console.log(`\nPARTIAL RESULT: only ${items.length} of ${testItems.length} test items`);
}
console.table({
  Method: saved.run.method,
  "Test items": items.length,
  "Failed items (counted as wrong)": scores.failed,
  Accuracy: percent(scores.accuracy),
  "Macro-F1": percent(scores.macroF1),
  "Priority accuracy": percent(scores.priorityAccuracy),
  "Recall@5": "not applicable (no examples)",
  "Average latency (without failed items)": latency === undefined ? "unknown" : `${(latency / 1000).toFixed(1)} s`,
  Model: saved.run.model,
  CPU: saved.run.hardware.cpu,
  RAM: `${saved.run.hardware.ramGib} GiB`,
  GPU: saved.run.hardware.gpu,
});
for (const { id, error } of saved.results) {
  if (error && items.some((item) => item.id === id)) console.log(`Failed: ${id}: ${error}`);
}
console.log("Scores show agreement with the dataset's own labels, some of which are wrong (ADR 0008).");
console.log(`Saved in ${file}`);

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function readGpu(): string {
  try {
    const query = ["--query-gpu=name,memory.total", "--format=csv,noheader"];
    return execFileSync("nvidia-smi", query, { encoding: "utf8" }).trim();
  } catch {
    return "no NVIDIA GPU found";
  }
}
