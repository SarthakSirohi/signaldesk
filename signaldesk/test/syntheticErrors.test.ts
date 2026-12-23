import { expect, it } from "vitest";
import { createSyntheticErrors } from "../src/evaluation/syntheticErrors.js";
import { fingerprintErrorLog } from "../src/fingerprint.js";

it("creates a different error log from each of the 45 templates, the same ones every time", () => {
  const errorLogs = createSyntheticErrors();

  expect(new Set(errorLogs.map(({ text }) => fingerprintErrorLog("any", text))).size).toBe(45);
  expect(errorLogs.every(({ text }) => !/[{}]/.test(text))).toBe(true);
  expect(createSyntheticErrors()).toEqual(errorLogs);
});
