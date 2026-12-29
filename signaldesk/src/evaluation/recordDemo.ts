import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";
import { sendNextActions, sendNextReviewNotice } from "../actions.js";
import { createClassifier } from "../classifier.js";
import { DEFAULT_THRESHOLD } from "../config.js";
import { createIndexes, listIncidents } from "../database.js";
import { loadEmbedder } from "../embedder.js";
import { groupErrorLog } from "../grouping.js";
import { countSearchable, createSearchIndexes, knowledgeBase } from "../knowledgeBase.js";
import { processNextIncident } from "../processing.js";
import { createSender } from "../senders.js";
import { createTicketIncident } from "../tickets.js";
import { createTriage } from "../triage.js";
import { DEMO_ERRORS, DEMO_TICKETS } from "./demoSignals.js";
import { MODEL_FOLDER, MONGODB_URI } from "./files.js";
import { fillIn } from "./syntheticErrors.js";

// Triages a set of our own signals with the real LLM, search and rules, and saves the incidents for
// the recorded demo of the dashboard. Only Kafka is left out. Needs the database with a filled
// knowledge base, and Ollama. Takes about 4 minutes. Run it with: npm run demo:record
const RECORDING_FILE = fileURLToPath(new URL("../../dashboard/src/recording.json", import.meta.url));
const MINUTE_MS = 60_000;

const config = {
  ollamaUrl: process.env.OLLAMA_URL ?? "http://127.0.0.1:11434",
  ollamaModel: process.env.OLLAMA_MODEL ?? "qwen3:4b-instruct",
};
const mongo = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
// Its own database, so that real incidents are neither shown nor changed. The name is new each
// time, because MongoDB can mistake a deleted search index for a new one of the same name.
const db = mongo.db(`signaldesk_demo_${Date.now()}`);

try {
  const seedEntries = await knowledgeBase(mongo.db()).find({ origin: "seed" }).toArray();
  if (seedEntries.length === 0) throw new Error("The knowledge base is empty; run: npm run knowledge:load");
  await createIndexes(db);
  await knowledgeBase(db).insertMany(seedEntries);
  await createSearchIndexes(db);
  while ((await countSearchable(db, "seed")) < seedEntries.length) {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  const start = Date.now() - 60 * MINUTE_MS;
  for (const { machine, text, count, minute } of DEMO_ERRORS) {
    for (let repeat = 0; repeat < count; repeat++) {
      const time = new Date(start + minute * MINUTE_MS + repeat * 4000);
      await groupErrorLog(db, { machine, text: fillIn(text, `${text} #${repeat}`) }, time);
    }
  }
  for (const [index, { minute, ...ticket }] of DEMO_TICKETS.entries()) {
    const id = `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
    await createTicketIncident(db, { id, ...ticket }, new Date(start + minute * MINUTE_MS));
  }

  const embed = await loadEmbedder(MODEL_FOLDER);
  const triage = createTriage(db, embed, createClassifier(config), DEFAULT_THRESHOLD);
  for (;;) {
    const processed = await processNextIncident(db, triage);
    if (!processed) break;
    console.log(`${processed.outcome}: ${processed.incident.text.split("\n")[0]}`);
  }
  const mock = createSender();
  while (await sendNextActions(db, mock));
  while (await sendNextReviewNotice(db, mock));

  const { incidents, total } = await listIncidents(db, { limit: 1000, offset: 0 });
  const recording = {
    recordedAt: new Date(),
    health: {
      status: "ok",
      dependencies: {
        mongodb: { status: "available" },
        kafka: { status: "available" },
        ollama: { status: "available" },
      },
    },
    incidents: incidents.map(({ _id, examples, ...incident }) => ({
      id: _id,
      ...incident,
      // Without their texts, which belong to the dataset and are not published here (ADR 0006).
      examples: examples?.map(({ id, category, priority }) => ({ id, category, priority })),
    })),
  };
  await writeFile(RECORDING_FILE, `${JSON.stringify(recording, null, 1)}\n`);
  console.log(`Saved ${total} incidents in ${RECORDING_FILE}`);
} finally {
  await db.dropDatabase();
  await mongo.close();
}
