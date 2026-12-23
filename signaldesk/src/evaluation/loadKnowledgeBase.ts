import { MongoClient } from "mongodb";
import { CATEGORIES } from "../classifier.js";
import { loadEmbedder } from "../embedder.js";
import { createSearchIndexes, knowledgeBase } from "../knowledgeBase.js";
import { readTickets } from "./dataset.js";
import { selectItems } from "./evaluationItems.js";
import { MODEL_FOLDER, MONGODB_URI, readDataset } from "./files.js";
import { findNearCopies, selectSeedEntries } from "./seedEntries.js";

// Fills the knowledge base with seed entries, replacing any earlier ones.
// Run it with: npm run knowledge:load
const tickets = readTickets(await readDataset());
const items = selectItems(tickets);

console.log("Selecting tickets and creating their embeddings, which takes a minute or two...");
const embed = await loadEmbedder(MODEL_FOLDER);
const entries = await selectSeedEntries(tickets, items, embed);

const mongo = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
try {
  const collection = knowledgeBase(mongo.db());
  await createSearchIndexes(mongo.db());
  // Adds the new entries before removing old ones, so that the worker always finds some.
  await collection.bulkWrite(
    entries.map((entry) => ({
      replaceOne: { filter: { _id: entry._id }, replacement: entry, upsert: true },
    })),
  );
  await collection.deleteMany({ origin: "seed", _id: { $nin: entries.map(({ _id }) => _id) } });

  // Checks what is really stored, not what we meant to store.
  const stored = await collection.find().toArray();
  const seedEntries = stored.filter(({ origin }) => origin === "seed");
  console.table(
    Object.fromEntries(
      [...CATEGORIES, undefined].map((category) => [
        category ?? "(total)",
        {
          "seed entries": seedEntries.filter((entry) => !category || entry.category === category)
            .length,
        },
      ]),
    ),
  );

  // Not the review entries, because evaluation never searches them.
  const { exact, near } = await findNearCopies(seedEntries, items, embed);
  console.log(`Compared ${seedEntries.length} seed entries with ${items.length} evaluation items:`);
  console.log(`  exact copies: ${exact.length}, near copies: ${near.length}`);
  if (exact.length + near.length > 0) {
    console.error("Evaluation items have leaked into the knowledge base:", [...exact, ...near]);
    process.exitCode = 1;
  }
} finally {
  await mongo.close();
}
