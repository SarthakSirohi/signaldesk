import { setTimeout as sleep } from "node:timers/promises";
import { MongoClient } from "mongodb";
import { createClassifier } from "./classifier.js";
import { loadConfig } from "./config.js";
import { dependencyChecks } from "./dependencies.js";
import { closeQuietIncidents } from "./grouping.js";
import { getHealth } from "./health.js";
import { startIntake } from "./intake.js";
import { processNextIncident } from "./processing.js";

const HEALTH_INTERVAL_MS = 30_000;
const CLAIM_INTERVAL_MS = 1000;

const config = loadConfig(process.env);
// Without a database, give up well within the 15 s that Compose allows for a clean shutdown.
const mongo = new MongoClient(config.mongodbUri, { serverSelectionTimeoutMS: 5000 });
const checks = dependencyChecks(config, mongo);
const stopping = new AbortController();
// Stopping cancels a call in progress, which can take up to 2 minutes.
const classify = createClassifier(config, stopping.signal);

process.once("SIGTERM", () => stopping.abort());

const intake = await startIntake(config.kafkaBroker, mongo.db());
const processing = processIncidents();
console.log("SignalDesk worker is running");

// Intake and processing run in the background. This loop closes quiet incidents and logs health changes.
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
await processing;
await mongo.close();

/** Processes incidents one at a time until the worker stops. */
async function processIncidents(): Promise<void> {
  while (!stopping.signal.aborted) {
    try {
      const processed = await processNextIncident(
        mongo.db(),
        classify,
        () => new Date(),
        stopping.signal,
      );
      if (processed) {
        const { incident, outcome, error } = processed;
        const reason = error ? ` (${error})` : "";
        console.log(`Incident ${incident._id}, try ${incident.tries}: ${outcome}${reason}`);
        continue;
      }
    } catch (error) {
      // Usually the database is down. A claimed incident can be claimed again when its lock expires.
      console.error("Could not process incidents, will try again:", error);
    }
    await sleep(CLAIM_INTERVAL_MS, undefined, { signal: stopping.signal }).catch(() => {});
  }
}
