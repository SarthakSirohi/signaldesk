import { appendFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Classify } from "../src/classifier.js";
import type { EvaluationItem } from "../src/evaluation/evaluationItems.js";
import { openResults, type RunDetails } from "../src/evaluation/results.js";
import { evaluateItems } from "../src/evaluation/evaluateItems.js";

let folder: string;
let file: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "signaldesk-"));
  file = join(folder, "results", "llm-only.jsonl");
});
afterEach(() => rm(folder, { recursive: true }));

const run: RunDetails = {
  method: "LLM only",
  model: "qwen3:4b-instruct",
  promptHash: "abc",
  itemsHash: "def",
  hardware: { cpu: "Any CPU", ramGib: 16, gpu: "Any GPU" },
};
const items = ["1", "2", "3"].map(
  (id): EvaluationItem => ({ id, split: "test", text: id, category: "bug", priority: "P2" }),
);
const bug = { category: "bug", priority: "P2", llmConfidence: 0.9, reason: "It fails" } as const;
const ids = (results: { id: string }[]) => results.map(({ id }) => id);
const available = async () => {};

describe("saved results", () => {
  it("continue an interrupted run without repeating items", async () => {
    const first = await openResults(file, run);
    await evaluateItems(items.slice(0, 2), first, async () => bug, available);

    const asked: string[] = [];
    const classify: Classify = async (text) => {
      asked.push(text);
      return bug;
    };
    const second = await openResults(file, run);
    await evaluateItems(items, second, classify, available);

    expect(asked).toEqual(["3"]);
    expect(ids(second.results)).toEqual(["1", "2", "3"]);
  });

  it("are saved as each item finishes", async () => {
    const saved = await openResults(file, run);
    const savedBefore: number[] = [];
    const classify: Classify = async () => {
      savedBefore.push((await openResults(file, run)).results.length);
      return bug;
    };

    await evaluateItems(items, saved, classify, available);

    expect(savedBefore).toEqual([0, 1, 2]);
  });

  it("lose only the result that was being written during a crash", async () => {
    await evaluateItems(items.slice(0, 1), await openResults(file, run), async () => bug, available);
    await appendFile(file, '{"id":"2","laten');

    const reopened = await openResults(file, run);
    expect(ids(reopened.results)).toEqual(["1"]);

    await evaluateItems(items, reopened, async () => bug, available);
    expect(ids((await openResults(file, run)).results)).toEqual(["1", "2", "3"]);
  });

  it.each([{ model: "llama3.2:latest" }, { promptHash: "changed" }, { itemsHash: "changed" }])(
    "can't be continued by a different run: %o",
    async (change) => {
      await openResults(file, run);
      const before = await readFile(file, "utf8");

      await expect(openResults(file, { ...run, ...change })).rejects.toThrow(/different/);
      expect(await readFile(file, "utf8")).toBe(before);
    },
  );
});

describe("evaluateItems", () => {
  const failsOn2: Classify = async (text) => {
    if (text === "2") throw new Error("Invalid reply");
    return bug;
  };

  it("saves a failed item with its error and continues", async () => {
    const saved = await openResults(file, run);

    await evaluateItems(items, saved, failsOn2, available);

    expect(ids(saved.results)).toEqual(["1", "2", "3"]);
    expect(saved.results[1]).toMatchObject({ error: "Invalid reply" });
  });

  it("stops without blaming the item when the LLM is unavailable", async () => {
    const saved = await openResults(file, run);
    const unavailable = async () => {
      throw new Error("Cannot reach Ollama");
    };

    await expect(evaluateItems(items, saved, failsOn2, unavailable)).rejects.toThrow(
      "Cannot reach Ollama",
    );
    expect(ids(saved.results)).toEqual(["1"]);
  });
});
