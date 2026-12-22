import { setTimeout as sleep } from "node:timers/promises";
import { MongoClient } from "mongodb";
import { loadConfig } from "./config.js";
import { dependencyChecks } from "./dependencies.js";
import { closeQuietIncidents } from "./grouping.js";
import { getHealth } from "./health.js";
import { startIntake } from "./intake.js";

const LOOP_INTERVAL_MS = 30_000;

const config = loadConfig(process.env);
// Without a database, give up well within the 15 s that Compose allows for a clean shutdown.
const mongo = new MongoClient(config.mongodbUri, { serverSelectionTimeoutMS: 5000 });
const checks = dependencyChecks(config, mongo);
const stopping = new AbortController();

process.once("SIGTERM", () => stopping.abort());

const intake = await startIntake(config.kafkaBroker, mongo.db());
console.log("SignalDesk worker is running");

// Intake runs in the background. This loop closes quiet incidents and logs health changes.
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

  await sleep(LOOP_INTERVAL_MS, undefined, { signal: stopping.signal }).catch(() => {});
}

await intake.disconnect();
await mongo.close();
