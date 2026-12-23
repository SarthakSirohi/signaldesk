import { describe, expect, it } from "vitest";
import { sendNextActions, sendNextReviewNotice } from "../src/actions.js";
import type { Classification } from "../src/classifier.js";
import { incidents } from "../src/database.js";
import { closeQuietIncidents, groupErrorLog } from "../src/grouping.js";
import type { Message } from "../src/messages.js";
import { processNextIncident } from "../src/processing.js";
import type { Sender } from "../src/senders.js";
import type { Triage } from "../src/triage.js";
import { useTestDatabase } from "./testDatabase.js";

const db = useTestDatabase("actions");
const onlyIncident = async () => (await incidents(db).find().toArray())[0];

const start = new Date("2026-12-23T10:00:00Z");
const later = (seconds: number) => new Date(start.getTime() + seconds * 1000);
const at = (seconds: number) => () => later(seconds);
const LOCK_SECONDS = 5 * 60;
const LOCK_EXPIRED = "No result was saved before the lock expired";

/** Processes one new incident at the start, with this classification. */
async function processOne(
  result: Pick<Classification, "category" | "priority">,
  needsReview = false,
): Promise<void> {
  const triage: Triage = async () => ({
    classification: { ...result, llmConfidence: 0.9, reason: "The disk is full." },
    examples: [],
    agreement: needsReview ? 0.2 : 0.8,
    finalConfidence: needsReview ? 0.55 : 0.85,
    needsReview,
  });
  await groupErrorLog(db, { machine: "web-1", text: "Disk full" }, start);
  await processNextIncident(db, triage, at(0));
}

/** A sender that remembers what it sent, and fails for the services that are down. */
function fakeSender(...down: Message["to"][]) {
  const sent: Message[] = [];
  const sender: Sender = {
    isMock: false,
    send: async (message) => {
      if (down.includes(message.to)) throw new Error(`Cannot reach ${message.to}`);
      sent.push(message);
    },
  };
  return { ...sender, sent };
}

describe("an incident with actions", () => {
  const p0Bug = { category: "bug", priority: "P0" } as const;

  it("waits as ACTION_PENDING with its actions saved", async () => {
    await processOne(p0Bug);

    expect(await onlyIncident()).toMatchObject({
      status: "ACTION_PENDING",
      actions: [{ type: "slack" }, { type: "github_issue" }],
      actionTries: 0,
    });
  });

  it("becomes DONE when all actions are sent, each marked with its time", async () => {
    await processOne(p0Bug);
    const sender = fakeSender();

    expect(await sendNextActions(db, sender, at(5))).toMatchObject({ outcome: "sent" });

    expect(sender.sent.map(({ to }) => to).sort()).toEqual(["github", "slack"]);
    expect(await onlyIncident()).toMatchObject({
      status: "DONE",
      actions: [
        { type: "slack", sentAt: later(5) },
        { type: "github_issue", sentAt: later(5) },
      ],
    });
    expect(await sendNextActions(db, sender, at(100_000))).toBeNull();
  });

  it("marks actions that mock mode only recorded", async () => {
    await processOne(p0Bug);

    await sendNextActions(db, { ...fakeSender(), isMock: true }, at(0));

    expect(await onlyIncident()).toMatchObject({
      status: "DONE",
      actions: [
        { type: "slack", sentAt: start, isMock: true },
        { type: "github_issue", sentAt: start, isMock: true },
      ],
    });
  });

  it("skips actions already sent when it tries again", async () => {
    await processOne(p0Bug);

    expect(await sendNextActions(db, fakeSender("slack"), at(0))).toMatchObject({
      outcome: "will retry",
      error: "Cannot reach slack",
    });
    expect(await onlyIncident()).toMatchObject({
      status: "ACTION_PENDING",
      actions: [{ type: "slack" }, { type: "github_issue", sentAt: start }],
      lastError: "Cannot reach slack",
    });

    const sender = fakeSender();
    expect(await sendNextActions(db, sender, at(29))).toBeNull();
    await sendNextActions(db, sender, at(30));

    expect(sender.sent.map(({ to }) => to)).toEqual(["slack"]);
    expect(await onlyIncident()).toMatchObject({ status: "DONE" });
  });

  it("has its own 4 tries, and never classifies again", async () => {
    await processOne(p0Bug);
    const isDown = fakeSender("slack", "github");

    for (const seconds of [0, 30, 150]) {
      expect(await sendNextActions(db, isDown, at(seconds))).toMatchObject({
        outcome: "will retry",
      });
    }
    expect(await sendNextActions(db, isDown, at(749))).toBeNull();
    expect(await sendNextActions(db, isDown, at(750))).toMatchObject({ outcome: "failed" });

    expect(await onlyIncident()).toMatchObject({ status: "FAILED", tries: 1, actionTries: 4 });
    expect(await sendNextActions(db, fakeSender(), at(100_000))).toBeNull();
    const mustNotRun: Triage = async () => {
      throw new Error("Classified again");
    };
    expect(await processNextIncident(db, mustNotRun, at(100_000))).toBeNull();
  });

  it("is sent by only one of many simultaneous workers", async () => {
    await processOne(p0Bug);
    const sender = fakeSender();

    await Promise.all(Array.from({ length: 10 }, () => sendNextActions(db, sender, at(0))));

    expect(sender.sent).toHaveLength(2);
  });

  it("can be sent by another worker once a crashed one's lock has expired", async () => {
    await processOne(p0Bug);
    await crashWhile((sender) => sendNextActions(db, sender, at(0)));

    expect(await sendNextActions(db, fakeSender(), at(LOCK_SECONDS - 1))).toBeNull();
    expect(await sendNextActions(db, fakeSender(), at(LOCK_SECONDS))).toMatchObject({
      outcome: "sent",
    });
  });

  it("becomes FAILED when the worker crashed on every try", async () => {
    await processOne(p0Bug);
    for (const tries of [0, 1, 2, 3]) {
      await crashWhile((sender) => sendNextActions(db, sender, at(tries * LOCK_SECONDS)));
    }

    expect(await sendNextActions(db, fakeSender(), at(4 * LOCK_SECONDS))).toBeNull();
    expect(await onlyIncident()).toMatchObject({ status: "FAILED", lastError: LOCK_EXPIRED });
  });

  it("becomes DONE after a crash on the last try, if everything had been sent", async () => {
    await processOne(p0Bug);
    await incidents(db).updateOne(
      {},
      { $set: { actionTries: 4, "actions.0.sentAt": start, "actions.1.sentAt": start } },
    );
    const sender = fakeSender();

    await sendNextActions(db, sender, at(LOCK_SECONDS));

    expect(sender.sent).toEqual([]);
    expect(await onlyIncident()).toMatchObject({ status: "DONE" });
  });

  it("goes straight to DONE when no rule matches", async () => {
    await processOne({ category: "other", priority: "P3" });

    expect(await onlyIncident()).toMatchObject({ status: "DONE", actions: [] });
    expect(await onlyIncident()).not.toHaveProperty("claimableAt");
    expect(await sendNextActions(db, fakeSender(), at(0))).toBeNull();
  });
});

describe("an incident that needs review", () => {
  const p0Outage = { category: "outage", priority: "P0" } as const;

  it("has a review notice saved, but no actions", async () => {
    await processOne(p0Outage, true);

    expect(await onlyIncident()).toMatchObject({
      status: "NEEDS_REVIEW",
      reviewNotice: { tries: 0 },
    });
    expect(await onlyIncident()).not.toHaveProperty("actions");
    expect(await sendNextActions(db, fakeSender(), at(0))).toBeNull();
  });

  it("tells reviewers in Slack once, even when the signal repeats", async () => {
    await processOne(p0Outage, true);
    const sender = fakeSender();

    expect(await sendNextReviewNotice(db, sender, at(5))).toMatchObject({ outcome: "sent" });
    await groupErrorLog(db, { machine: "web-1", text: "Disk full" }, later(60));

    expect(await sendNextReviewNotice(db, sender, at(100_000))).toBeNull();
    expect(sender.sent).toEqual([{ to: "slack", text: expect.stringContaining("Disk full") }]);
    expect(await onlyIncident()).toMatchObject({
      status: "NEEDS_REVIEW",
      count: 2,
      reviewNotice: { tries: 1, sentAt: later(5) },
    });
  });

  it("marks a notice that mock mode only recorded", async () => {
    await processOne(p0Outage, true);

    await sendNextReviewNotice(db, { ...fakeSender(), isMock: true }, at(0));

    expect(await onlyIncident()).toMatchObject({ reviewNotice: { sentAt: start, isMock: true } });
  });

  it("keeps waiting for review when the notice can't be sent in 4 tries", async () => {
    await processOne(p0Outage, true);
    const isDown = fakeSender("slack");

    for (const seconds of [0, 30, 150]) {
      expect(await sendNextReviewNotice(db, isDown, at(seconds))).toMatchObject({
        outcome: "will retry",
      });
    }
    expect(await sendNextReviewNotice(db, isDown, at(749))).toBeNull();
    expect(await sendNextReviewNotice(db, isDown, at(750))).toMatchObject({ outcome: "failed" });

    expect(await sendNextReviewNotice(db, fakeSender(), at(100_000))).toBeNull();
    expect(await onlyIncident()).toMatchObject({
      status: "NEEDS_REVIEW",
      reviewNotice: { tries: 4, lastError: "Cannot reach slack" },
    });
    expect((await onlyIncident())?.reviewNotice).not.toHaveProperty("sentAt");
  });

  it("stops trying when the worker crashed on every try", async () => {
    await processOne(p0Outage, true);
    for (const tries of [0, 1, 2, 3]) {
      await crashWhile((sender) => sendNextReviewNotice(db, sender, at(tries * LOCK_SECONDS)));
    }

    expect(await sendNextReviewNotice(db, fakeSender(), at(4 * LOCK_SECONDS))).toBeNull();
    expect(await onlyIncident()).toMatchObject({
      status: "NEEDS_REVIEW",
      reviewNotice: { tries: 4, lastError: LOCK_EXPIRED },
    });
  });

  it("is still announced after it has closed", async () => {
    await processOne(p0Outage, true);
    await closeQuietIncidents(db, later(300));

    expect(await sendNextReviewNotice(db, fakeSender(), at(300))).toMatchObject({
      outcome: "sent",
    });
  });

  it("is no longer announced once it has been reviewed", async () => {
    await processOne(p0Outage, true);
    // Reviewing arrives with issue #14. All that matters here is that the status has changed.
    await incidents(db).updateOne({}, { $set: { status: "DONE" } });

    expect(await sendNextReviewNotice(db, fakeSender(), at(0))).toBeNull();
  });
});

/** Leaves a claim behind the way a crash does: the sender never answers, so nothing is saved. */
async function crashWhile(work: (sender: Sender) => Promise<unknown>): Promise<void> {
  await new Promise<void>((claimed) => {
    void work({
      isMock: false,
      send: () => {
        claimed();
        return new Promise(() => {});
      },
    });
  });
}
