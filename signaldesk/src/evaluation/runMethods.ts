import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpus, totalmem } from "node:os";
import { join } from "node:path";
import { type Db, MongoClient } from "mongodb";
import { classificationRequest, createClassifier } from "../classifier.js";
import { EMBEDDING_MODEL, loadEmbedder } from "../embedder.js";
import {
  countSearchable,
  createSearchIndexes,
  type Embed,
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
import { type EvaluationItem, selectItems } from "./evaluationItems.js";
import { MODEL_FOLDER, MONGODB_URI, RESULTS_FOLDER, readDataset } from "./files.js";
import { openResults, type RunDetails, type SavedResults } from "./results.js";
import { hiddenFor, selectReviewItems } from "./reviewItems.js";
import { findNearCopies } from "./seedEntries.js";

export interface Method {
  name: string;
  // Where its results are saved, in the results folder.
  file: string;
  // Absent for a method without examples.
  search?: SearchType;
}

export interface FinishedRun {
  // The items that were evaluated: the whole split, unless there was a limit.
  items: EvaluationItem[];
  splitSize: number;
  // One for each method, in the same order.
  finished: SavedResults[];
}

const WARM_UP_TEXT = "Warm-up: the printer on the second floor is out of paper.";

const config = {
  ollamaUrl: process.env.OLLAMA_URL ?? "http://127.0.0.1:11434",
  ollamaModel: process.env.OLLAMA_MODEL ?? "qwen3:4b-instruct",
};

// Classifies the items of one split with each method, or only the first ones when there is a limit.
// Continues an interrupted run. Stops when the results could not be trusted.
export async function runMethods(
  split: EvaluationItem["split"],
  methods: Method[],
  limit?: number,
): Promise<FinishedRun> {
  const evaluationItems = selectItems(readTickets(await readDataset()));

  const modelDigest = await checkOllama(config);
  const embed = await loadEmbedder(MODEL_FOLDER);
  const classify = createClassifier(config);
  const hardware = readHardware();

  const mongo = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  const db = mongo.db();
  try {
    const { entries, ...knowledge } = await readSeedEntries(db);
    await checkForCopies(entries, evaluationItems, embed);
    const splitItems = [...evaluationItems, ...selectReviewItems(entries)].filter(
      (item) => item.split === split,
    );
    const items = splitItems.slice(0, limit);
    await createSearchIndexes(db);
    if ((await countSearchable(db, "seed")) < entries.length) {
      throw new Error("Some seed entries can't be searched yet; try again in a minute");
    }

    const finished: SavedResults[] = [];
    for (const { name, file, search } of methods) {
      const run: RunDetails = {
        method: name,
        model: config.ollamaModel,
        requestHash: hashRequest(modelDigest, search),
        itemsHash: hash(splitItems),
        ...(search && { knowledge }),
        hardware,
      };
      const saved = await openResults(join(RESULTS_FOLDER, file), run);
      const steps: MethodSteps = { classify };
      if (search) {
        steps.findExamples = async (text, id) => {
          const hidden = hiddenFor(id, entries);
          const examples = await findExamples(db, embed, text, { search, origin: "seed", hidden });
          // Fewer would be scored as if the method were bad, when the search is broken.
          if (examples.length < EXAMPLE_COUNT) throw new Error("The search found too few examples");
          return examples;
        };
      }
      await runMethod(items, saved, steps);
      if (search && (await readSeedEntries(db)).hash !== knowledge.hash) {
        throw new Error(`The seed entries changed during this run; delete ${file} and start again`);
      }
      finished.push(saved);
    }
    return { items, splitSize: splitItems.length, finished };
  } finally {
    await mongo.close();
  }
}

async function runMethod(
  items: EvaluationItem[],
  saved: SavedResults,
  steps: MethodSteps,
): Promise<void> {
  const remaining = withoutResult(items, saved).length;
  console.log(`${saved.run.method}: ${items.length - remaining} of ${items.length} already done`);
  if (remaining === 0) return;

  // The first call can be slow, such as when the model has to be loaded, so it is not counted.
  try {
    await steps.classify(WARM_UP_TEXT, await steps.findExamples?.(WARM_UP_TEXT, "warm-up"));
  } catch (error) {
    // Even an invalid reply has warmed up the model.
    if (!(error instanceof InvalidReplyError)) throw error;
  }
  await evaluateItems(items, saved, steps);
}

async function readSeedEntries(db: Db) {
  const entries = await knowledgeBase(db)
    .find({ origin: "seed" })
    .sort({ _id: 1 })
    .toArray();
  if (entries.length === 0) {
    throw new Error("The knowledge base has no seed entries; run: npm run knowledge:load");
  }
  return { entries, seedEntries: entries.length, hash: hash(entries) };
}

// Stops the evaluation when the seed entries hold copies of evaluation items.
async function checkForCopies(
  entries: KnowledgeEntry[],
  evaluationItems: EvaluationItem[],
  embed: Embed,
): Promise<void> {
  const { exact, near } = await findNearCopies(entries, evaluationItems, embed);
  console.log(
    `Compared ${entries.length} seed entries with ${evaluationItems.length} evaluation items: ` +
      `${exact.length} exact copies, ${near.length} near copies`,
  );
  if (exact.length + near.length > 0) {
    throw new Error("Evaluation items have leaked into the knowledge base; run: npm run knowledge:load");
  }
}

// Changes with the model, the prompt and, for a RAG method, the search settings.
function hashRequest(modelDigest: string, search?: SearchType): string {
  // Long enough to be shortened, so that a new length limit changes the hash too.
  const text = "x".repeat(100_000);
  if (!search) return hash([modelDigest, classificationRequest(config, text)]);

  const example: Example = { id: "any", text, category: "other", priority: "P3" };
  const request = classificationRequest(config, text, [example]);
  return hash([modelDigest, request, search, SEARCH_SETTINGS, EMBEDDING_MODEL]);
}

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function readHardware(): RunDetails["hardware"] {
  return {
    cpu: cpus()[0]?.model.trim() ?? "unknown",
    ramGib: Math.round(totalmem() / 1024 ** 3),
    gpu: readGpu(),
  };
}

function readGpu(): string {
  try {
    const query = ["--query-gpu=name,memory.total", "--format=csv,noheader"];
    return execFileSync("nvidia-smi", query, { encoding: "utf8" }).trim();
  } catch {
    return "no NVIDIA GPU found";
  }
}
