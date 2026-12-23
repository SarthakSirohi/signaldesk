import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";
import { CATEGORIES } from "../classifier.js";
import { loadEmbedder } from "../embedder.js";
import { createSearchIndexes, type KnowledgeEntry, knowledgeBase } from "../knowledgeBase.js";
import { readTickets, textOf } from "./dataset.js";
import { selectItems } from "./evaluationItems.js";
import { readDataset } from "./files.js";
import { findOverlaps, selectSeedTickets } from "./seedTickets.js";

// Fills the knowledge base with seed entries, replacing any earlier ones.
// Run it with: npm run knowledge:load
const mongodbUri =
  process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27018/signaldesk?directConnection=true";
const modelFolder = fileURLToPath(new URL("../../data/models", import.meta.url));

const tickets = readTickets(await readDataset());
const items = selectItems(tickets);
const seedTickets = selectSeedTickets(tickets, items);

console.log(`Creating embeddings for ${seedTickets.length} tickets...`);
const embed = await loadEmbedder(modelFolder);
const entries: KnowledgeEntry[] = [];
for (const ticket of seedTickets) {
  const text = textOf(ticket);
  const { id, category, priority } = ticket;
  entries.push({ _id: id, origin: "seed", text, category, priority, embedding: await embed(text) });
}

const mongo = new MongoClient(mongodbUri, { serverSelectionTimeoutMS: 5000 });
try {
  const collection = knowledgeBase(mongo.db());
  await createSearchIndexes(mongo.db());
  await collection.deleteMany({ origin: "seed" });
  await collection.insertMany(entries);

  // Checks what is really stored, not what we meant to store.
  const stored = await collection.find({ origin: "seed" }).toArray();
  console.table(
    Object.fromEntries(
      [...CATEGORIES, undefined].map((category) => [
        category ?? "(total)",
        { "seed entries": stored.filter((entry) => !category || entry.category === category).length },
      ]),
    ),
  );

  const all = await collection.find().toArray();
  const { exact, near } = findOverlaps(
    all.map(({ _id, text }) => ({ id: _id, text })),
    items,
  );
  console.log(`Compared ${all.length} entries with ${items.length} evaluation items:`);
  console.log(`  exact copies: ${exact.length}, near copies: ${near.length}`);
  if (exact.length + near.length > 0) {
    console.error("Evaluation items have leaked into the knowledge base:", [...exact, ...near]);
    process.exitCode = 1;
  }
} finally {
  await mongo.close();
}
