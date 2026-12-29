import { MongoClient } from "mongodb";
import { EXAMPLE_COUNT, knowledgeBase } from "../knowledgeBase.js";
import { MONGODB_URI } from "./files.js";
import { mostCommon, predictFromNeighbours } from "./neighbours.js";
import { percent } from "./report.js";

// Shows how far a ticket's text decides its labels at all, without an LLM: each seed entry gets the
// most common label of the 5 others that are closest in meaning. Needs the database with a filled
// knowledge base. Takes a few seconds. Run it with: npm run labels
const mongo = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
const entries = await knowledgeBase(mongo.db())
  .find({ origin: "seed" })
  .toArray()
  .finally(() => mongo.close());
if (entries.length === 0) throw new Error("The knowledge base has no seed entries; run: npm run knowledge:load");

const rows = (["category", "priority"] as const).map((label) => {
  const labels = entries.map((entry) => entry[label]);
  const always = mostCommon(labels);
  const predictions = predictFromNeighbours(entries, label, EXAMPLE_COUNT);
  const share = (isRight: (index: number) => boolean) =>
    percent(labels.filter((_, index) => isRight(index)).length / labels.length);
  return [
    label,
    {
      "From similar tickets": share((index) => predictions[index] === labels[index]),
      "Always the most common": share((index) => labels[index] === always),
    },
  ];
});
console.log(`${entries.length} seed entries`);
console.table(Object.fromEntries(rows));
