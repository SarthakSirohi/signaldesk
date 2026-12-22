import { MongoClient } from "mongodb";
import { loadConfig } from "./config.js";
import { createIndexes } from "./database.js";
import { createTicketsTopic, TICKETS_TOPIC } from "./kafka.js";

// Runs once before the API and worker start. Running it again changes nothing.
const config = loadConfig(process.env);

const topicCreated = await createTicketsTopic(config.kafkaBroker);
console.log(`Kafka topic "${TICKETS_TOPIC}": ${topicCreated ? "created" : "already exists"}`);

const mongo = new MongoClient(config.mongodbUri);
try {
  await createIndexes(mongo.db());
  console.log("Database indexes: ready");
} finally {
  await mongo.close();
}
