import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MongoClient } from "mongodb";
import { createIndexes } from "../database.js";
import { createHourOfErrors, replayErrors } from "./errorReplay.js";
import { MONGODB_URI, RESULTS_FOLDER } from "./files.js";
import { percent } from "./report.js";

// Measures how many LLM calls grouping saves on a fixed hour of generated errors.
// Needs the database, but not Ollama or Kafka. Run it with: npm run savings
const mongo = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
// Its own database, so that real incidents are neither counted nor changed.
const db = mongo.db("signaldesk_savings");

try {
  await db.dropDatabase();
  await createIndexes(db);
  const result = await replayErrors(db, createHourOfErrors());
  const { errorLogs, differentErrors, incidents, llmCalls } = result;
  const share = 1 - llmCalls / errorLogs;

  console.table({
    "Error logs, so LLM calls without grouping": errorLogs,
    "Different errors": differentErrors,
    Incidents: incidents,
    "LLM calls with grouping": llmCalls,
  });
  console.log(`Grouping saved ${percent(share)} of the LLM calls.

- The errors are generated, and this depends on how repetitive they are. If none repeated, grouping
  would save nothing.
- An error that comes back after 5 quiet minutes starts a new incident, and so needs another call.
- Tickets are not in this set: each one gets its own incident, so grouping saves nothing on them.`);

  const file = join(RESULTS_FOLDER, "grouping-savings.json");
  await mkdir(RESULTS_FOLDER, { recursive: true });
  await writeFile(file, `${JSON.stringify({ ...result, savedShare: share }, null, 2)}\n`);
  console.log(`- Saved in ${file}`);
} finally {
  await db.dropDatabase();
  await mongo.close();
}
