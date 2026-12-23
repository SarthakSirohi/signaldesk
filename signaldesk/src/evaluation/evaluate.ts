import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpus, totalmem } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { MongoClient } from "mongodb";
import { z } from "zod";
import { classificationRequest, createClassifier } from "../classifier.js";
import { EMBEDDING_MODEL, loadEmbedder } from "../embedder.js";
import {
  countSearchable,
  createSearchIndexes,
  type Example,
  EXAMPLE_COUNT,
  findExamples,
  type KnowledgeEntry,
  knowledgeBase,
  SEARCH_SETTINGS,
  type SearchType,
} from "../knowledgeBase.js";
import { checkOllama, InvalidReplyError } from "../ollama.js";
import { readTickets } from "./dataset.js";
import { evaluateItems, type MethodSteps, withoutResult } from "./evaluateItems.js";
import { selectItems } from "./evaluationItems.js";
import { MODEL_FOLDER, MONGODB_URI, RESULTS_FOLDER, readDataset } from "./files.js";
import { openResults, type RunDetails, type SavedResults } from "./results.js";
import { calculateScores } from "./scores.js";
import { findNearCopies } from "./seedEntries.js";

// Compares the four methods on the test items. Run it again to continue an interrupted run.
// Run it with: npm run evaluate, or: npm run evaluate -- --limit 5
const { values } = parseArgs({ options: { limit: { type: "string" } } });
const limit = z.coerce.number().int().min(1).optional().parse(values.limit);

const METHODS: { name: string; file: string; search?: SearchType }[] = [
  { name: "LLM only", file: "llm-only.jsonl" },
  { name: "vector RAG", file: "vector-rag.jsonl", search: "vector" },
  { name: "keyword RAG", file: "keyword-rag.jsonl", search: "keyword" },
  { name: "hybrid RAG", file: "hybrid-rag.jsonl", search: "hybrid" },
];
const WARM_UP_TEXT = "Warm-up: the printer on the second floor is out of paper.";

const config = {
  ollamaUrl: process.env.OLLAMA_URL ?? "http://127.0.0.1:11434",
  ollamaModel: process.env.OLLAMA_MODEL ?? "qwen3:4b-instruct",
};
const evaluationItems = selectItems(readTickets(await readDataset()));
const testItems = evaluationItems.filter(({ split }) => split === "test");
const items = testItems.slice(0, limit);

const modelDigest = await checkOllama(config);
const embed = await loadEmbedder(MODEL_FOLDER);
const classify = createClassifier(config);
const hardware = {
  cpu: cpus()[0]?.model.trim() ?? "unknown",
  ramGib: Math.round(totalmem() / 1024 ** 3),
  gpu: readGpu(),
};

const mongo = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
try {
  const { entries, ...knowledge } = await readSeedEntries();
  await checkForCopies(entries);
  await createSearchIndexes(mongo.db());
  if ((await countSearchable(mongo.db(), "seed")) < entries.length) {
    throw new Error("Some seed entries can't be searched yet; try again in a minute");
  }

  const finished: SavedResults[] = [];
  for (const { name, file, search } of METHODS) {
    const run: RunDetails = {
      method: name,
      model: config.ollamaModel,
      requestHash: hashRequest(search),
      itemsHash: hash(testItems),
      ...(search && { knowledge }),
      hardware,
    };
    const saved = await openResults(join(RESULTS_FOLDER, file), run);
    const steps: MethodSteps = { classify };
    if (search) {
      steps.findExamples = async (text) => {
        const examples = await findExamples(mongo.db(), embed, text, { search, origin: "seed" });
        // Fewer would be scored as if the method were bad, when the search is broken.
        if (examples.length < EXAMPLE_COUNT) throw new Error("The search found too few examples");
        return examples;
      };
    }
    await runMethod(saved, steps);
    if (search && (await readSeedEntries()).hash !== knowledge.hash) {
      throw new Error(`The seed entries changed during this run; delete ${file} and start again`);
    }
    finished.push(saved);
  }
  showComparison(finished, knowledge.seedEntries);
} finally {
  await mongo.close();
}

/** Reads the seed entries, with a hash of their contents. */
async function readSeedEntries() {
  const entries = await knowledgeBase(mongo.db())
    .find({ origin: "seed" })
    .sort({ _id: 1 })
    .toArray();
  if (entries.length === 0) {
    throw new Error("The knowledge base has no seed entries; run: npm run knowledge:load");
  }
  return { entries, seedEntries: entries.length, hash: hash(entries) };
}

/** Stops the evaluation when the seed entries hold copies of evaluation items. */
async function checkForCopies(entries: KnowledgeEntry[]): Promise<void> {
  const { exact, near } = await findNearCopies(entries, evaluationItems, embed);
  console.log(
    `Compared ${entries.length} seed entries with ${evaluationItems.length} evaluation items: ` +
      `${exact.length} exact copies, ${near.length} near copies`,
  );
  if (exact.length + near.length > 0) {
    throw new Error("Evaluation items have leaked into the knowledge base; run: npm run knowledge:load");
  }
}

async function runMethod(saved: SavedResults, steps: MethodSteps): Promise<void> {
  const remaining = withoutResult(items, saved).length;
  console.log(`${saved.run.method}: ${items.length - remaining} of ${items.length} already done`);
  if (remaining === 0) return;

  // The first call can be slow, such as when the model has to be loaded, so it is not counted.
  try {
    await steps.classify(WARM_UP_TEXT, await steps.findExamples?.(WARM_UP_TEXT));
  } catch (error) {
    // Even an invalid reply has warmed up the model.
    if (!(error instanceof InvalidReplyError)) throw error;
  }
  await evaluateItems(items, saved, steps);
}

/** Changes with the model, the prompt and, for a RAG method, the search settings. */
function hashRequest(search?: SearchType): string {
  // Long enough to be shortened, so that a new length limit changes the hash too.
  const text = "x".repeat(100_000);
  if (!search) return hash([modelDigest, classificationRequest(config, text)]);

  const example: Example = { id: "any", text, category: "other", priority: "P3" };
  const request = classificationRequest(config, text, [example]);
  return hash([modelDigest, request, search, SEARCH_SETTINGS, EMBEDDING_MODEL]);
}

function showComparison(finished: SavedResults[], seedEntries: number): void {
  const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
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
    items.length < testItems.length
      ? `\nPARTIAL RESULT: only ${items.length} of ${testItems.length} test items`
      : `\nAll ${testItems.length} test items`,
  );
  console.table(Object.fromEntries(rows));
  for (const { run, results } of finished) {
    for (const { id, error } of results) {
      if (error && items.some((item) => item.id === id)) {
        console.log(`Failed: ${run.method}, ${id}: ${error}`);
      }
    }
  }
  console.log(`Model: ${config.ollamaModel}, with ${seedEntries} seed entries`);
  console.log(`Hardware: ${hardware.cpu}, ${hardware.ramGib} GiB RAM, ${hardware.gpu}`);
  console.log(`
- Scores show agreement with the dataset's own labels, some of which are wrong (ADR 0008).
- ${items.length} items can't separate methods with similar scores: one item is ${percent(1 / items.length)}.
- Failed items count as wrong, and are left out of the average latency.
- Recall@5 is the number of an item's 5 examples that have its category, divided by 5, averaged over the items.
  With 5 examples and more than 5 entries per category, this is the same as precision@5.
- Results are saved in ${RESULTS_FOLDER}`);
}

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
