import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createFile } from "../src/evaluation/files.js";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "signaldesk-"));
});
afterAll(async () => {
  await rm(folder, { recursive: true });
});

it("creates a file once and never overwrites it, because it may hold hand labels", async () => {
  const path = join(folder, "labelling.csv");

  expect(await createFile(path, "hand labels")).toBe(true);
  expect(await createFile(path, "a new selection")).toBe(false);

  expect(await readFile(path, "utf8")).toBe("hand labels");
});
