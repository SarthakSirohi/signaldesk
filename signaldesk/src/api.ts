import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { dependencyChecks } from "./dependencies.js";
import { getHealth } from "./health.js";
import { createTicketProducer, publishTicket } from "./kafka.js";

const config = loadConfig(process.env);
const mongo = new MongoClient(config.mongodbUri);
const ticketProducer = createTicketProducer(config.kafkaBroker);
const checks = dependencyChecks(config, mongo);

const app = createApp({
  db: mongo.db(),
  publishTicket: (ticket) => publishTicket(ticketProducer, ticket),
  getHealth: () => getHealth(checks),
  // Built from dashboard/, next to the folder that this file runs from.
  dashboardFolder: fileURLToPath(new URL("../dashboard/dist", import.meta.url)),
});

const server = app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`SignalDesk API is running on port ${config.port}`);
});

process.once("SIGTERM", () => {
  server.close(() => void Promise.all([ticketProducer.disconnect(), mongo.close()]));
});
