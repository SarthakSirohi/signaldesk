import { MongoClient } from "mongodb";
import { loadConfig } from "./config.js";
import { createIndexes, incidents } from "./database.js";
import { createSearchIndexes } from "./knowledgeBase.js";
import { createTicketsTopic, TICKETS_TOPIC } from "./kafka.js";

// Runs once before the API and worker start. Running it again changes nothing.
const config = loadConfig(process.env);

const topicCreated = await createTicketsTopic(config.kafkaBroker);
console.log(`Kafka topic "${TICKETS_TOPIC}": ${topicCreated ? "created" : "already exists"}`);

const mongo = new MongoClient(config.mongodbUri);
try {
  await createIndexes(mongo.db());
  await createSearchIndexes(mongo.db());
  console.log("Database indexes: ready");

  // Incidents saved before processing existed lack these fields, so they could never be claimed.
  const { modifiedCount } = await incidents(mongo.db()).updateMany(
    { tries: { $exists: false } },
    { $set: { tries: 0, claimableAt: new Date() } },
  );
  if (modifiedCount > 0) console.log(`Older incidents made ready to process: ${modifiedCount}`);
} finally {
  await mongo.close();
}
