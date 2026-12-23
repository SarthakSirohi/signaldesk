import { appendFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Classify } from "../src/classifier.js";
import type { EvaluationItem } from "../src/evaluation/evaluationItems.js";
import { openResults, type RunDetails } from "../src/evaluation/results.js";
import { evaluateItems } from "../src/evaluation/evaluateItems.js";
import { InvalidReplyError } from "../src/ollama.js";

let folder: string;
let file: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "signaldesk-"));
  file = join(folder, "results", "hybrid-rag.jsonl");
});
afterEach(() => rm(folder, { recursive: true }));

const run: RunDetails = {
  method: "hybrid RAG",
  model: "qwen3:4b-instruct",
  requestHash: "abc",
  itemsHash: "def",
  knowledge: { seedEntries: 645, hash: "ghi" },
  hardware: { cpu: "Any CPU", ramGib: 16, gpu: "Any GPU" },
};
const items = ["1", "2", "3"].map(
  (id): EvaluationItem => ({ id, split: "test", text: id, category: "bug", priority: "P2" }),
);
const bug = { category: "bug", priority: "P2", llmConfidence: 0.9, reason: "It fails" } as const;
const ids = (results: { id: string }[]) => results.map(({ id }) => id);

describe("saved results", () => {
  it("continue an interrupted run without repeating items", async () => {
    const first = await openResults(file, run);
    await evaluateItems(items.slice(0, 2), first, { classify: async () => bug });

    const asked: string[] = [];
    const classify: Classify = async (text) => {
      asked.push(text);
      return bug;
    };
    const second = await openResults(file, run);
    await evaluateItems(items, second, { classify });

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

    await evaluateItems(items, saved, { classify });

    expect(savedBefore).toEqual([0, 1, 2]);
  });

  it("lose only the result that was being written during a crash", async () => {
    await evaluateItems(items.slice(0, 1), await openResults(file, run), { classify: async () => bug });
    await appendFile(file, '{"id":"2","laten');

    const reopened = await openResults(file, run);
    expect(ids(reopened.results)).toEqual(["1"]);

    await evaluateItems(items, reopened, { classify: async () => bug });
    expect(ids((await openResults(file, run)).results)).toEqual(["1", "2", "3"]);
  });

  it.each([
    { model: "llama3.2:latest" },
    { requestHash: "changed" },
    { itemsHash: "changed" },
    { knowledge: { seedEntries: 645, hash: "changed" } },
    { hardware: { ...run.hardware, gpu: "Another GPU" } },
  ])(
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
  const failsOn2With =
    (error: Error): Classify =>
    async (text) => {
      if (text === "2") throw error;
      return bug;
    };

  it("saves an invalid reply as a failed item and continues", async () => {
    const saved = await openResults(file, run);

    const classify = failsOn2With(new InvalidReplyError("Unknown category"));
    await evaluateItems(items, saved, { classify });

    expect(ids(saved.results)).toEqual(["1", "2", "3"]);
    expect(saved.results[1]).toMatchObject({ error: "Unknown category" });
  });

  it("stops at any other problem, so that the item can be tried again", async () => {
    const saved = await openResults(file, run);
    const classify = failsOn2With(new Error("Ollama answered 500"));

    await expect(evaluateItems(items, saved, { classify })).rejects.toThrow("Ollama answered 500");
    expect(ids(saved.results)).toEqual(["1"]);
  });

  it("shows the LLM the examples that were found, and saves them, even for an invalid reply", async () => {
    const saved = await openResults(file, run);
    const example = { id: "ticket-9", text: "It broke", category: "bug", priority: "P1" } as const;
    const shown: unknown[] = [];
    const classify: Classify = async (text, examples) => {
      shown.push(examples);
      return failsOn2With(new InvalidReplyError("Unknown category"))(text);
    };

    await evaluateItems(items, saved, { classify, findExamples: async () => [example] });

    expect(shown).toEqual([[example], [example], [example]]);
    expect(saved.results.map(({ examples }) => examples)).toEqual(
      Array(3).fill([{ id: "ticket-9", category: "bug" }]),
    );
  });
});
