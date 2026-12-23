import { describe, expect, it } from "vitest";
import { incidents } from "../src/database.js";
import { closeQuietIncidents, groupErrorLog } from "../src/grouping.js";
import { claimIncident, processNextIncident } from "../src/processing.js";
import { createTicketIncident } from "../src/tickets.js";
import type { Triage } from "../src/triage.js";
import { useTestDatabase } from "./testDatabase.js";

const db = useTestDatabase("processing");
const onlyIncident = async () => (await incidents(db).find().toArray())[0];

const start = new Date("2026-12-23T10:00:00Z");
const later = (seconds: number) => new Date(start.getTime() + seconds * 1000);
const LOCK_SECONDS = 5 * 60;
const LOCK_EXPIRED = "No result was saved before the lock expired";

const diskFull = { machine: "web-1", text: "Disk full" };
const chargedTwice = { id: "ticket-1", subject: "Charged twice", body: "Please refund me." };
// Matches no rule, so it goes straight to DONE. Actions have their own tests.
const minorBug = {
  category: "bug",
  priority: "P3",
  llmConfidence: 0.9,
  reason: "The disk is full.",
} as const;
const similar = {
  id: "ticket-9",
  text: "No space left on device",
  category: "outage",
  priority: "P1",
} as const;
const confident = {
  classification: minorBug,
  examples: [similar],
  agreement: 0.8,
  finalConfidence: 0.85,
  needsReview: false,
} as const;
const succeeds: Triage = async () => ({ ...confident, examples: [similar] });
const fails: Triage = async () => {
  throw new Error("Ollama is not running");
};
const at = (seconds: number) => () => later(seconds);

describe("claimIncident", () => {
  it("claims a new incident and counts the try", async () => {
    await groupErrorLog(db, diskFull, start);

    expect(await claimIncident(db, start)).toMatchObject({ text: "Disk full", tries: 1 });
    expect(await onlyIncident()).toMatchObject({ status: "PROCESSING", tries: 1 });
  });

  it("gives one of many simultaneous claims the incident", async () => {
    await groupErrorLog(db, diskFull, start);

    const claims = await Promise.all(Array.from({ length: 10 }, () => claimIncident(db, start)));

    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it("claims the incident that has waited longest", async () => {
    await createTicketIncident(db, chargedTwice, later(1));
    await groupErrorLog(db, diskFull, start);

    expect(await claimIncident(db, later(2))).toMatchObject({ text: "Disk full" });
    expect(await claimIncident(db, later(2))).toMatchObject({ source: "ticket" });
    expect(await claimIncident(db, later(2))).toBeNull();
  });

  it("claims an incident again only when its 5-minute lock has expired", async () => {
    await groupErrorLog(db, diskFull, start);
    await claimIncident(db, start);

    expect(await claimIncident(db, later(LOCK_SECONDS - 1))).toBeNull();
    expect(await claimIncident(db, later(LOCK_SECONDS))).toMatchObject({ tries: 2 });
  });

  it("shows a crash as the last error once the lock has expired", async () => {
    await groupErrorLog(db, diskFull, start);
    await claimIncident(db, start);

    await claimIncident(db, later(LOCK_SECONDS));

    expect(await onlyIncident()).toMatchObject({ status: "PROCESSING", lastError: LOCK_EXPIRED });
  });

  it("claims a closed incident, because closing says nothing about triage", async () => {
    await groupErrorLog(db, diskFull, start);
    await closeQuietIncidents(db, later(300));

    expect(await claimIncident(db, later(300))).toMatchObject({ isOpen: false });
  });
});

describe("processNextIncident", () => {
  it("does nothing when no incident is waiting", async () => {
    expect(await processNextIncident(db, succeeds, at(0))).toBeNull();
  });

  it("classifies the incident's text and saves the result with its examples", async () => {
    await groupErrorLog(db, diskFull, start);
    const triageByText: Triage = async (text) => ({
      ...confident,
      classification: { ...minorBug, reason: `Read: ${text}` },
      examples: [similar],
    });

    await processNextIncident(db, triageByText, at(0));

    expect(await onlyIncident()).toMatchObject({
      status: "DONE",
      tries: 1,
      classification: { ...minorBug, reason: "Read: Disk full" },
      examples: [similar],
      agreement: 0.8,
      finalConfidence: 0.85,
    });
  });

  it("leaves an uncertain incident waiting for review, even when it repeats", async () => {
    await groupErrorLog(db, diskFull, start);
    const isUnsure: Triage = async () => ({
      ...confident,
      examples: [similar],
      agreement: 0.2,
      finalConfidence: 0.55,
      needsReview: true,
    });

    expect(await processNextIncident(db, isUnsure, at(0))).toMatchObject({
      outcome: "needs review",
    });
    await groupErrorLog(db, diskFull, later(60));

    expect(await processNextIncident(db, succeeds, at(100_000))).toBeNull();
    expect(await onlyIncident()).toMatchObject({
      status: "NEEDS_REVIEW",
      classification: minorBug,
      agreement: 0.2,
      finalConfidence: 0.55,
      count: 2,
    });
  });

  it("only raises the count when a finished but open incident repeats", async () => {
    await groupErrorLog(db, diskFull, start);
    await processNextIncident(db, succeeds, at(0));

    await groupErrorLog(db, diskFull, later(60));

    expect(await processNextIncident(db, fails, at(60))).toBeNull();
    expect(await onlyIncident()).toMatchObject({ status: "DONE", count: 2, tries: 1 });
  });

  it("retries after 30 seconds, 2 minutes and 10 minutes, then marks it FAILED", async () => {
    await groupErrorLog(db, diskFull, start);

    // Each try fails at once, so the next one starts exactly one delay later.
    for (const [tryAt, delay] of [[0, 30], [30, 120], [150, 600]] as const) {
      await processNextIncident(db, fails, at(tryAt));
      expect(await onlyIncident()).toMatchObject({
        status: "NEW",
        lastError: "Ollama is not running",
      });
      expect(await processNextIncident(db, fails, at(tryAt + delay - 1))).toBeNull();
    }
    await processNextIncident(db, fails, at(750));

    expect(await onlyIncident()).toMatchObject({
      status: "FAILED",
      tries: 4,
      lastError: "Ollama is not running",
    });
    expect(await processNextIncident(db, succeeds, at(100_000))).toBeNull();
  });

  it("measures the retry delay from the failure, not from the claim", async () => {
    await groupErrorLog(db, diskFull, start);
    let now = start;
    const failsAfterTwoMinutes: Triage = async () => {
      now = later(120);
      throw new Error("The LLM took too long");
    };

    await processNextIncident(db, failsAfterTwoMinutes, () => now);

    expect(await processNextIncident(db, succeeds, at(149))).toBeNull();
    expect(await processNextIncident(db, succeeds, at(150))).not.toBeNull();
  });

  it("gives the incident back without using up a try when the worker is stopped", async () => {
    await groupErrorLog(db, diskFull, start);
    const stopping = new AbortController();
    const stoppedMidway: Triage = async () => {
      stopping.abort();
      throw new Error("The call was cancelled");
    };

    expect(await processNextIncident(db, stoppedMidway, at(0), stopping.signal)).toMatchObject({
      outcome: "given back",
    });

    expect(await onlyIncident()).toMatchObject({ status: "NEW", tries: 0 });
    expect(await onlyIncident()).not.toHaveProperty("lastError");
    expect(await processNextIncident(db, succeeds, at(0))).toMatchObject({ outcome: "done" });
  });

  it("marks an incident FAILED when the worker crashed on every try", async () => {
    await groupErrorLog(db, diskFull, start);
    // A claim with no result is what a crash leaves behind.
    for (const tries of [0, 1, 2, 3]) await claimIncident(db, later(tries * LOCK_SECONDS));

    expect(await processNextIncident(db, succeeds, at(4 * LOCK_SECONDS))).toBeNull();

    expect(await onlyIncident()).toMatchObject({
      status: "FAILED",
      tries: 4,
      lastError: LOCK_EXPIRED,
    });
  });

  describe.each([
    ["result", succeeds],
    ["failure", fails],
  ])("when a worker that lost its lock has a late %s", (_kind, lateAnswer) => {
    it("keeps the newer result", async () => {
      await groupErrorLog(db, diskFull, start);
      const newer = { ...minorBug, reason: "The newer result" };
      const overtaken: Triage = async (text) => {
        await processNextIncident(db, async () => ({ ...confident, classification: newer, examples: [] }), at(LOCK_SECONDS));
        return lateAnswer(text);
      };

      expect(await processNextIncident(db, overtaken, at(0))).toMatchObject({
        outcome: "lock lost",
      });
      expect(await onlyIncident()).toMatchObject({
        status: "DONE",
        tries: 2,
        classification: newer,
        lastError: LOCK_EXPIRED,
      });
    });

    it("does not end the claim of a second worker that is still busy", async () => {
      await groupErrorLog(db, diskFull, start);
      const overtaken: Triage = async (text) => {
        await claimIncident(db, later(LOCK_SECONDS));
        return lateAnswer(text);
      };

      expect(await processNextIncident(db, overtaken, at(0))).toMatchObject({
        outcome: "lock lost",
      });
      expect(await onlyIncident()).toMatchObject({ status: "PROCESSING", tries: 2 });
    });

    it("leaves an incident that ran out of tries FAILED", async () => {
      await groupErrorLog(db, diskFull, start);
      for (const tries of [0, 1, 2]) await claimIncident(db, later(tries * LOCK_SECONDS));
      const overtaken: Triage = async (text) => {
        await claimIncident(db, later(4 * LOCK_SECONDS));
        return lateAnswer(text);
      };

      expect(await processNextIncident(db, overtaken, at(3 * LOCK_SECONDS))).toMatchObject({
        outcome: "lock lost",
      });
      expect(await onlyIncident()).toMatchObject({ status: "FAILED", lastError: LOCK_EXPIRED });
    });
  });
});
