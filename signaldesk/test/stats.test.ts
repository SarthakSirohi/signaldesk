import { expect, it } from "vitest";
import { incidents, type Labels } from "../src/database.js";
import { groupErrorLog } from "../src/grouping.js";
import { processNextIncident } from "../src/processing.js";
import { reviewIncident } from "../src/review.js";
import { getStats } from "../src/stats.js";
import { createTicketIncident } from "../src/tickets.js";
import type { Triage } from "../src/triage.js";
import { useTestDatabase } from "./testDatabase.js";

const db = useTestDatabase("stats");
const now = new Date("2026-12-23T10:00:00Z");

const nothing = {
  signals: 0,
  incidents: 0,
  errorLogs: { signals: 0, incidents: 0 },
  tickets: { signals: 0, incidents: 0 },
  byStatus: { NEW: 0, PROCESSING: 0, NEEDS_REVIEW: 0, ACTION_PENDING: 0, DONE: 0, FAILED: 0 },
  byCategory: {
    billing: 0,
    auth: 0,
    bug: 0,
    outage: 0,
    feature_request: 0,
    other: 0,
    unclassified: 0,
  },
};

const answers =
  (labels: Labels, needsReview = false): Triage =>
  async () => ({
    classification: { ...labels, llmConfidence: 0.9, reason: "Because." },
    examples: [],
    agreement: 0,
    finalConfidence: 0.45,
    needsReview,
  });
const addTicket = (id: string) => createTicketIncident(db, { id, subject: "Help", body: id }, now);

it("shows every status and category, even when there is nothing to count", async () => {
  expect(await getStats(db)).toEqual(nothing);
});

it("compares signals with incidents, for error logs and tickets separately", async () => {
  for (const ms of [1500, 900, 27]) {
    await groupErrorLog(db, { machine: "web-1", text: `Query took ${ms} ms` }, now);
  }
  await groupErrorLog(db, { machine: "web-2", text: "Disk full" }, now);
  await addTicket("ticket-1");
  await addTicket("ticket-2");

  expect(await getStats(db)).toEqual({
    ...nothing,
    signals: 6,
    incidents: 4,
    errorLogs: { signals: 4, incidents: 2 },
    tickets: { signals: 2, incidents: 2 },
    byStatus: { ...nothing.byStatus, NEW: 4 },
    byCategory: { ...nothing.byCategory, unclassified: 4 },
  });
});

it("counts a corrected incident under the reviewer's category", async () => {
  await addTicket("ticket-1");
  await processNextIncident(db, answers({ category: "other", priority: "P3" }), () => now);
  await addTicket("ticket-2");
  await processNextIncident(db, answers({ category: "other", priority: "P3" }, true), () => now);
  const waiting = await incidents(db).findOne({ status: "NEEDS_REVIEW" });
  await reviewIncident(db, String(waiting?._id), { category: "billing", priority: "P1" }, now);

  expect(await getStats(db)).toMatchObject({
    byStatus: { ...nothing.byStatus, DONE: 1, ACTION_PENDING: 1 },
    byCategory: { ...nothing.byCategory, other: 1, billing: 1 },
  });
});
