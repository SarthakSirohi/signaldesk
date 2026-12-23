import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Classification } from "../classifier.js";
import type { Example } from "../knowledgeBase.js";

export interface RunDetails {
  method: string;
  model: string;
  /** Changes with the model's version, the prompt and, for a RAG method, the search settings. */
  requestHash: string;
  /** Changes with the evaluated items and their labels. */
  itemsHash: string;
  /** The searched seed entries. Absent for a method without examples. */
  knowledge?: { seedEntries: number; hash: string };
  hardware: { cpu: string; ramGib: number; gpu: string };
}

export type ItemResult = {
  id: string;
  latencyMs: number;
  /** Absent for a method without examples. */
  examples?: Pick<Example, "id" | "category">[];
} & (
  | { classification: Classification; error?: undefined }
  | { error: string; classification?: undefined }
);

export interface SavedResults {
  run: RunDetails;
  results: ItemResult[];
  add(result: ItemResult): Promise<void>;
}

/**
 * Opens the results of an earlier run to continue it, or starts a new file. The first line holds
 * the run's details, and each later line one result.
 */
export async function openResults(file: string, run: RunDetails): Promise<SavedResults> {
  const content = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  // A crash can leave half a line at the end. Every complete line ends with a line break.
  const complete = content.slice(0, content.lastIndexOf("\n") + 1);
  const [savedRun = run, ...results] = complete
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line)) as [RunDetails?, ...ItemResult[]];

  if (!isDeepStrictEqual(savedRun, run)) {
    throw new Error(
      `${file} belongs to a different model, prompt, search, knowledge base, ` +
        "set of items or computer; move it away to start again",
    );
  }

  await mkdir(dirname(file), { recursive: true });
  if (complete === "") await writeFile(file, toLine(run));
  else if (complete !== content) await writeFile(file, complete);

  return {
    run: savedRun,
    results,
    async add(result) {
      await appendFile(file, toLine(result));
      results.push(result);
    },
  };
}

function toLine(value: object): string {
  return `${JSON.stringify(value)}\n`;
}
