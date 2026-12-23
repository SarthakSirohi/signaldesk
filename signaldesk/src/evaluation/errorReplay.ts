import { createHash } from "node:crypto";
import type { Db } from "mongodb";
import { incidents } from "../database.js";
import { type ErrorLog, groupErrorLog } from "../grouping.js";
import { processNextIncident } from "../processing.js";
import type { Triage } from "../triage.js";
import { ERROR_TEMPLATES, fillIn } from "./syntheticErrors.js";

export interface TimedErrorLog extends ErrorLog {
  /** When it arrives, counted from the start of the replay. */
  seconds: number;
}

export interface ReplayResult {
  errorLogs: number;
  /** How many fingerprints they have. More incidents than this means that some errors came back. */
  differentErrors: number;
  incidents: number;
  llmCalls: number;
}

const MOST_REPEATS = 40;
const HOUR_SECONDS = 60 * 60;

/**
 * Creates one hour of error logs, the same ones every time. We assume that a few errors cause most
 * of the logs: the first template is used 40 times, the second 40/2 times, the third 40/3 times,
 * and so on. The times are spread over the hour without any pattern.
 */
export function createHourOfErrors(): TimedErrorLog[] {
  return ERROR_TEMPLATES.flatMap(({ machine, text }, index) =>
    Array.from({ length: Math.round(MOST_REPEATS / (index + 1)) }, (_, repeat) => {
      const seed = `${text} #${repeat}`;
      const seconds = createHash("sha256").update(`time of ${seed}`).digest().readUInt32BE() % HOUR_SECONDS;
      return { machine, text: fillIn(text, seed), seconds };
    }),
  ).sort((a, b) => a.seconds - b.seconds);
}

/**
 * Sends error logs through the real grouping and processing, with a simulated clock and an LLM that
 * only counts its calls. Every call succeeds, so retries are not counted. The database must be empty.
 */
export async function replayErrors(db: Db, errorLogs: TimedErrorLog[]): Promise<ReplayResult> {
  let llmCalls = 0;
  const countCall: Triage = async () => {
    llmCalls++;
    return {
      classification: { category: "other", priority: "P3", llmConfidence: 1, reason: "Not read." },
      examples: [],
      agreement: 1,
      finalConfidence: 1,
      needsReview: false,
    };
  };

  for (const { seconds, ...errorLog } of errorLogs) {
    const now = new Date(seconds * 1000);
    await groupErrorLog(db, errorLog, now);
    await processNextIncident(db, countCall, () => now);
  }

  return {
    errorLogs: errorLogs.length,
    differentErrors: (await incidents(db).distinct("fingerprint")).length,
    incidents: await incidents(db).countDocuments(),
    llmCalls,
  };
}
