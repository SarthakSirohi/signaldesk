import { setTimeout as sleep } from "node:timers/promises";
import { MongoClient } from "mongodb";
import { sendNextActions, sendNextReviewNotice } from "./actions.js";
import { createClassifier } from "./classifier.js";
import { loadConfig } from "./config.js";
import { dependencyChecks } from "./dependencies.js";
import { loadEmbedder } from "./embedder.js";
import { closeQuietIncidents } from "./grouping.js";
import { getHealth } from "./health.js";
import { startIntake } from "./intake.js";
import type { Embed } from "./knowledgeBase.js";
import { processNextIncident } from "./processing.js";
import { addNextReviewEntry } from "./reviewEntries.js";
import { createSender } from "./senders.js";
import { createTriage } from "./triage.js";

const HEALTH_INTERVAL_MS = 30_000;
const CLAIM_INTERVAL_MS = 1000;

const config = loadConfig(process.env);
// Without a database, give up well within the 15 s that Compose allows for a clean shutdown.
const mongo = new MongoClient(config.mongodbUri, { serverSelectionTimeoutMS: 5000 });
const checks = dependencyChecks(config, mongo);
const stopping = new AbortController();
process.once("SIGTERM", () => stopping.abort());

// A call can take up to 2 minutes, so stopping the worker cancels it.
const classify = createClassifier(config, stopping.signal);

const sender = createSender(config.senderSettings);
console.log(sender.isMock ? "Mock mode: messages are only recorded" : "Messages go to Slack and GitHub");

const intake = await startIntake(config.kafkaBroker, mongo.db());
let embedder: Promise<Embed> | undefined;
// Separate loops, so that a slow LLM call holds up no message, and so that each loop has at most
// one 10-second send, or one embedding, to finish when the worker stops.
const working = Promise.all([
  repeat("process incidents", processIncident),
  repeat("send actions", () => sendNext("Actions", sendNextActions)),
  repeat("send review notices", () => sendNext("Review notice", sendNextReviewNotice)),
  repeat("add reviews to the knowledge base", addReviewEntry),
]);
console.log("SignalDesk worker is running");

// Intake, processing and sending run in the background. This loop closes quiet incidents and logs health changes.
let lastHealth = "";
while (!stopping.signal.aborted) {
  const health = JSON.stringify(await getHealth(checks));
  if (health !== lastHealth) {
    console.log("Health:", health);
    lastHealth = health;
  }

  try {
    const closed = await closeQuietIncidents(mongo.db(), new Date());
    if (closed > 0) console.log(`Closed ${closed} quiet incident(s)`);
  } catch (error) {
    console.error("Could not close quiet incidents, will try again:", error);
  }

  await sleep(HEALTH_INTERVAL_MS, undefined, { signal: stopping.signal }).catch(() => {});
}

await intake.disconnect();
await working;
await mongo.close();

/** Classifies one incident. Returns whether there was one. */
async function processIncident(): Promise<boolean> {
  const triage = createTriage(mongo.db(), await getEmbedder(), classify, config.threshold);
  const processed = await processNextIncident(mongo.db(), triage, undefined, stopping.signal);
  if (!processed) return false;

  const { incident, outcome, error } = processed;
  logTry(`Incident ${incident._id}`, incident.tries, outcome, error);
  return true;
}

/** Adds one reviewed incident to the knowledge base. Returns whether there was one. */
async function addReviewEntry(): Promise<boolean> {
  const id = await addNextReviewEntry(mongo.db(), await getEmbedder());
  if (id) console.log(`Added ${id} to the knowledge base`);
  return id !== null;
}

/**
 * Loads the embedding model once for both loops that need it, or again after a failure. Only those
 * loops wait for it, because the first download takes a while and must not hold up intake.
 */
function getEmbedder(): Promise<Embed> {
  embedder ??= loadEmbedder(config.modelCacheDir).catch((error: unknown) => {
    embedder = undefined;
    throw error;
  });
  return embedder;
}

/** Sends one incident's actions or one review notice, if any is due. */
async function sendNext(kind: "Actions" | "Review notice", send: typeof sendNextActions) {
  const result = await send(mongo.db(), sender);
  if (result) {
    const { incident, tries, outcome, error } = result;
    logTry(`${kind} of incident ${incident._id}`, tries, outcome, error);
  }
  // Always pauses, because Slack accepts only about one message a second.
  return false;
}

function logTry(what: string, tries: number, outcome: string, error?: string): void {
  console.log(`${what}, try ${tries}: ${outcome}${error ? ` (${error})` : ""}`);
}

/** Repeats a piece of work until the worker stops. Pauses for a second when it returns false. */
async function repeat(description: string, work: () => Promise<boolean>): Promise<void> {
  while (!stopping.signal.aborted) {
    try {
      if (await work()) continue;
    } catch (error) {
      // Usually the database is down, or the embedding model can't be downloaded. Whatever was
      // claimed can be claimed again when its lock expires.
      console.error(`Could not ${description}, will try again:`, error);
    }
    await sleep(CLAIM_INTERVAL_MS, undefined, { signal: stopping.signal }).catch(() => {});
  }
}
