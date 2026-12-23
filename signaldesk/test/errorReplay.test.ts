import { expect, it } from "vitest";
import { createHourOfErrors, replayErrors } from "../src/evaluation/errorReplay.js";
import { fingerprintErrorLog } from "../src/fingerprint.js";
import { useTestDatabase } from "./testDatabase.js";

const db = useTestDatabase("error_replay");

it("counts one LLM call for each incident, however often its error repeats", async () => {
  const query = (seconds: number, ms: number) => ({ machine: "web-1", text: `Query took ${ms} ms`, seconds });

  const result = await replayErrors(db, [
    query(0, 1500),
    query(10, 900),
    { machine: "web-2", text: "Query took 27 ms", seconds: 20 },
    query(200, 31),
    // 5 quiet minutes later, so a new incident.
    query(500, 45),
  ]);

  expect(result).toEqual({ errorLogs: 5, differentErrors: 2, incidents: 3, llmCalls: 3 });
});

it("always creates the same hour of errors, in the order of their times", () => {
  const errors = createHourOfErrors();
  const times = errors.map(({ seconds }) => seconds);

  expect(createHourOfErrors()).toEqual(errors);
  expect(times).toEqual([...times].sort((a, b) => a - b));
  expect(times.every((seconds) => seconds >= 0 && seconds < 3600)).toBe(true);
});

it("repeats a few errors often and most of them rarely, with other details each time", () => {
  const errors = createHourOfErrors();
  const repeats = new Map<string, number>();
  for (const { machine, text } of errors) {
    const fingerprint = fingerprintErrorLog(machine, text);
    repeats.set(fingerprint, (repeats.get(fingerprint) ?? 0) + 1);
  }
  const counts = [...repeats.values()].sort((a, b) => b - a);

  expect(counts).toHaveLength(45);
  expect(counts.slice(0, 4)).toEqual([40, 20, 13, 10]);
  expect(counts.at(-1)).toBe(1);
  expect(new Set(errors.map(({ text }) => text)).size).toBeGreaterThan(100);
});
