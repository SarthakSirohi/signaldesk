import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { DEFAULT_THRESHOLD } from "../src/config.js";

// The same default stands in three files, because Compose can't read it from the code.
it.each([
  ["docker-compose.yml", `THRESHOLD: \${THRESHOLD:-${DEFAULT_THRESHOLD}}`],
  [".env.example", `THRESHOLD=${DEFAULT_THRESHOLD}\n`],
])("%s has the same default threshold as the code", async (file, setting) => {
  const content = await readFile(new URL(`../../${file}`, import.meta.url), "utf8");

  expect(content.replaceAll("\r\n", "\n")).toContain(setting);
});
