import { describe, expect, it } from "vitest";
import { sendNextActions } from "../src/actions.js";
import { incidents, type Labels } from "../src/database.js";
import { closeQuietIncidents, groupErrorLog } from "../src/grouping.js";
import type { Message } from "../src/messages.js";
import { processNextIncident } from "../src/processing.js";
import { reviewIncident } from "../src/review.js";
import type { Sender } from "../src/senders.js";
import type { Triage } from "../src/triage.js";
import { useTestDatabase } from "./testDatabase.js";

const db = useTestDatabase("review");

const start = new Date("2026-12-23T10:00:00Z");
const later = (seconds: number) => new Date(start.getTime() + seconds * 1000);
const at = (seconds: number) => () => later(seconds);

const p1Outage: Labels = { category: "outage", priority: "P1" };

const onlyIncident = async () => {
  const [incident] = await incidents(db).find().toArray();
  if (!incident) throw new Error("There is no incident");
  return incident;
};

/** Processes one new incident at the start, and returns its ID. */
async function processOne(labels: Labels, needsReview: boolean): Promise<string> {
  const triage: Triage = async () => ({
    classification: { ...labels, llmConfidence: 0.9, reason: "The disk is full." },
    examples: [],
    agreement: needsReview ? 0.2 : 0.8,
    finalConfidence: needsReview ? 0.55 : 0.85,
    needsReview,
  });
  await groupErrorLog(db, { machine: "web-1", text: "Disk full" }, start);
  await processNextIncident(db, triage, at(0));
  return String((await onlyIncident())._id);
}

/** Lets one incident fail on all 4 tries, so that it has no classification. Returns its ID. */
async function failOne(): Promise<string> {
  const fails: Triage = async () => {
    throw new Error("Ollama is not running");
  };
  await groupErrorLog(db, { machine: "web-1", text: "Disk full" }, start);
  for (const seconds of [0, 30, 150, 750]) await processNextIncident(db, fails, at(seconds));
  return String((await onlyIncident())._id);
}

/** A sender that remembers where it sent messages, and fails for a service that is down. */
function fakeSender(down?: Message["to"]) {
  const sentTo: Message["to"][] = [];
  const sender: Sender = {
    isMock: false,
    send: async ({ to }) => {
      if (to === down) throw new Error(`Cannot reach ${to}`);
      sentTo.push(to);
    },
  };
  return { ...sender, sentTo };
}

describe("reviewing an incident that needs review", () => {
  it("approves its classification, which makes its actions due", async () => {
    const id = await processOne(p1Outage, true);

    expect(await reviewIncident(db, id, {}, later(60))).toMatchObject({ outcome: "reviewed" });

    expect(await onlyIncident()).toMatchObject({
      status: "ACTION_PENDING",
      review: { ...p1Outage, reviewedAt: later(60) },
      actions: [{ type: "slack" }],
      actionTries: 0,
      claimableAt: later(60),
    });
  });

  it.each([
    ["category", { category: "bug" }, { category: "bug", priority: "P1" }, "github_issue"],
    ["priority", { priority: "P2" }, { category: "outage", priority: "P2" }, "slack"],
    ["category and priority", { category: "auth", priority: "P1" }, { category: "auth", priority: "P1" }, "slack"],
  ] as const)("corrects its %s, and its actions follow", async (_what, correction, review, type) => {
    const id = await processOne(p1Outage, true);

    await reviewIncident(db, id, correction, later(60));

    expect(await onlyIncident()).toMatchObject({
      status: "ACTION_PENDING",
      review,
      actions: [{ type }],
      // What the LLM said stays visible.
      classification: p1Outage,
    });
  });

  it("makes it DONE at once when no rule matches", async () => {
    const id = await processOne(p1Outage, true);

    await reviewIncident(db, id, { category: "other", priority: "P3" }, later(60));

    expect(await onlyIncident()).toMatchObject({ status: "DONE", actions: [] });
    expect(await onlyIncident()).not.toHaveProperty("claimableAt");
  });

  it("still works after the incident has closed", async () => {
    const id = await processOne(p1Outage, true);
    await closeQuietIncidents(db, later(300));

    expect(await reviewIncident(db, id, {}, later(301))).toMatchObject({ outcome: "reviewed" });

    expect(await onlyIncident()).toMatchObject({ status: "ACTION_PENDING", isOpen: false });
  });

  it("accepts only one of many simultaneous reviews", async () => {
    const id = await processOne(p1Outage, true);

    const results = await Promise.all(
      Array.from({ length: 10 }, () => reviewIncident(db, id, {}, later(60))),
    );

    expect(results.filter(({ outcome }) => outcome === "reviewed")).toHaveLength(1);
    expect(results.filter(({ outcome }) => outcome === "not reviewable")).toHaveLength(9);
  });
});

describe("refusing a review", () => {
  it.each(["NEW", "PROCESSING", "ACTION_PENDING", "DONE"] as const)(
    "leaves a %s incident unchanged",
    async (status) => {
      const id = await processOne(p1Outage, true);
      await incidents(db).updateOne({}, { $set: { status } });
      const before = await onlyIncident();

      expect(await reviewIncident(db, id, { category: "bug" }, later(60))).toEqual({
        outcome: "not reviewable",
        status,
      });

      expect(await onlyIncident()).toEqual(before);
    },
  );

  it.each(["6949f0000000000000000001", "not-an-id"])("does not find the unknown ID %s", async (id) => {
    expect(await reviewIncident(db, id, {}, start)).toEqual({ outcome: "not found" });
  });
});

describe("reviewing a FAILED incident without a classification", () => {
  it.each([{}, { category: "bug" }, { priority: "P1" }] as const)(
    "needs both a category and a priority, not only %j",
    async (submitted) => {
      const id = await failOne();

      expect(await reviewIncident(db, id, submitted, later(800))).toEqual({
        outcome: "incomplete",
      });

      expect(await onlyIncident()).toMatchObject({ status: "FAILED" });
    },
  );

  it("carries out its actions once both are given", async () => {
    const id = await failOne();

    await reviewIncident(db, id, { category: "bug", priority: "P0" }, later(800));
    const sender = fakeSender();
    await sendNextActions(db, sender, at(800));

    expect(sender.sentTo.sort()).toEqual(["github", "slack"]);
    expect(await onlyIncident()).toMatchObject({ status: "DONE" });
  });
});

describe("reviewing an incident whose actions FAILED", () => {
  /** Its GitHub Issue is sent at the start, but its Slack message never. */
  async function failToSendSlack(): Promise<string> {
    const id = await processOne({ category: "bug", priority: "P0" }, false);
    for (const seconds of [0, 30, 150, 750]) {
      await sendNextActions(db, fakeSender("slack"), at(seconds));
    }
    expect(await onlyIncident()).toMatchObject({ status: "FAILED" });
    return id;
  }

  it("sends only what was not sent yet, with a new set of tries", async () => {
    const id = await failToSendSlack();

    await reviewIncident(db, id, {}, later(800));
    expect(await sendNextActions(db, fakeSender("slack"), at(800))).toMatchObject({
      tries: 1,
      outcome: "will retry",
    });
    const sender = fakeSender();
    await sendNextActions(db, sender, at(830));

    expect(sender.sentTo).toEqual(["slack"]);
    expect(await onlyIncident()).toMatchObject({
      status: "DONE",
      actions: [
        { type: "slack", sentAt: later(830) },
        { type: "github_issue", sentAt: start },
      ],
    });
  });

  it("keeps a sent action that the correction no longer calls for", async () => {
    const id = await failToSendSlack();

    await reviewIncident(db, id, { category: "other", priority: "P3" }, later(800));

    expect((await onlyIncident()).actions).toEqual([{ type: "github_issue", sentAt: start }]);
    expect(await onlyIncident()).toMatchObject({ status: "DONE" });
  });

  it("is DONE at once when everything that the correction calls for was sent", async () => {
    const id = await failToSendSlack();

    await reviewIncident(db, id, { category: "feature_request", priority: "P2" }, later(800));

    expect((await onlyIncident()).actions).toEqual([{ type: "github_issue", sentAt: start }]);
    expect(await onlyIncident()).toMatchObject({ status: "DONE" });
  });

  it("starts from the earlier review when it is reviewed again", async () => {
    const id = await processOne(p1Outage, true);
    await reviewIncident(db, id, { category: "auth" }, later(60));
    for (const seconds of [60, 90, 210, 810]) {
      await sendNextActions(db, fakeSender("slack"), at(seconds));
    }

    await reviewIncident(db, id, { priority: "P0" }, later(900));

    expect(await onlyIncident()).toMatchObject({ review: { category: "auth", priority: "P0" } });
  });
});
