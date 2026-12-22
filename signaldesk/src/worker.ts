import { setTimeout as sleep } from "node:timers/promises";
import { MongoClient } from "mongodb";
import { loadConfig } from "./config.js";
import { dependencyChecks } from "./dependencies.js";
import { getHealth } from "./health.js";

const HEALTH_INTERVAL_MS = 30_000;

const config = loadConfig(process.env);
const mongo = new MongoClient(config.mongodbUri);
const checks = dependencyChecks(config, mongo);
const stopping = new AbortController();

process.once("SIGTERM", () => stopping.abort());

console.log("SignalDesk worker is running");

// For now the worker only logs its dependencies' health, whenever it changes.
let lastHealth = "";
while (!stopping.signal.aborted) {
  const health = JSON.stringify(await getHealth(checks));
  if (health !== lastHealth) {
    console.log("Health:", health);
    lastHealth = health;
  }
  await sleep(HEALTH_INTERVAL_MS, undefined, { signal: stopping.signal }).catch(() => {});
}

await mongo.close();
