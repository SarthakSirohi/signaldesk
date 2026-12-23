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
import { processNextIncident } from "./processing.js";
import { createSender } from "./senders.js";
import { createTriage, type Triage } from "./triage.js";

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
let triage: Triage | undefined;
// Sending has its own loop, so that a slow LLM call does not hold it up.
const working = Promise.all([repeat(processIncident), repeat(sendMessages)]);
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
  // Loaded here, because the first download takes a while and must not hold up intake.
  triage ??= createTriage(
    mongo.db(),
    await loadEmbedder(config.modelCacheDir),
    classify,
    config.threshold,
  );
  const processed = await processNextIncident(mongo.db(), triage, undefined, stopping.signal);
  if (!processed) return false;

  const { incident, outcome, error } = processed;
  logTry(`Incident ${incident._id}`, incident.tries, outcome, error);
  return true;
}

/** Sends one incident's actions and one review notice. Returns whether there were any. */
async function sendMessages(): Promise<boolean> {
  const actions = await sendNextActions(mongo.db(), sender);
  if (actions) {
    const { incident, tries, outcome, error } = actions;
    logTry(`Actions of incident ${incident._id}`, tries, outcome, error);
  }
  const notice = await sendNextReviewNotice(mongo.db(), sender);
  if (notice) {
    const { incident, tries, outcome, error } = notice;
    logTry(`Review notice of incident ${incident._id}`, tries, outcome, error);
  }
  return actions !== null || notice !== null;
}

function logTry(what: string, tries: number, outcome: string, error?: string): void {
  console.log(`${what}, try ${tries}: ${outcome}${error ? ` (${error})` : ""}`);
}

/** Repeats a piece of work until the worker stops, with a short pause when there is none. */
async function repeat(work: () => Promise<boolean>): Promise<void> {
  while (!stopping.signal.aborted) {
    try {
      if (await work()) continue;
    } catch (error) {
      // Usually the database is down, or the embedding model can't be downloaded. Whatever was
      // claimed can be claimed again when its lock expires.
      console.error("The worker had a problem, will try again:", error);
    }
    await sleep(CLAIM_INTERVAL_MS, undefined, { signal: stopping.signal }).catch(() => {});
  }
}
