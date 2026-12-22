import express from "express";
import { MongoClient } from "mongodb";
import { loadConfig } from "./config.js";
import { dependencyChecks } from "./dependencies.js";
import { getHealth } from "./health.js";

const config = loadConfig(process.env);
const mongo = new MongoClient(config.mongodbUri);
const checks = dependencyChecks(config, mongo);

const app = express();

// Always 200 while the API itself runs: the body says which dependency is down.
app.get("/health", async (_req, res) => {
  res.json(await getHealth(checks));
});

const server = app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`SignalDesk API is running on port ${config.port}`);
});

process.once("SIGTERM", () => {
  server.close(() => void mongo.close());
});
