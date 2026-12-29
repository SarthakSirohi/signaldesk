import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";
import { incidents } from "../database.js";
import { RESULTS_FOLDER } from "../evaluation/files.js";
import { EMBEDDING_DIMENSIONS, countSearchable, knowledgeBase } from "../knowledgeBase.js";

// Measures how SignalDesk scales with more workers, and what happens to tickets when workers are
// killed while they work. Takes about 8 minutes, mostly waiting for the killed workers' real
// 5-minute locks. Needs Docker, but not Ollama. Run it with: npm run crash-test
const COMPOSE_FILE = fileURLToPath(new URL("../../crash-test/compose.yml", import.meta.url));
const API = "http://127.0.0.1:8011";
const LLM = "http://127.0.0.1:11435";
const TIMEOUT_MS = 8 * 60 * 1000;

const mongo = new MongoClient("mongodb://127.0.0.1:27019/signaldesk?directConnection=true");
const db = mongo.db();
// Node.js exits early when it only waits for a request that got stuck while the containers start.
const keepAlive = setInterval(() => {}, 1000);

try {
  console.log("Starting a separate SignalDesk with one worker...");
  compose("build", "llm");
  compose("up", "-d");
  await until("the API answers", async () => {
    return (await fetch(`${API}/health`, { signal: AbortSignal.timeout(5000) })).ok;
  });
  await fillKnowledgeBase();
  // Warms up everything, such as the embedding model and the database, which are slow at first.
  await waitUntilDone(await submitTickets(30));

  const oneWorkerBefore = await measureSpeed(30);
  console.log(`1 worker: ${oneWorkerBefore.toFixed(2)} tickets a second`);

  await startWorkers(3);
  const threeWorkers = await measureSpeed(90);
  console.log(`3 workers: ${threeWorkers.toFixed(2)} tickets a second`);

  const crash = await killWorkersWhileWorking(90);
  console.log(crash);

  // Only one worker is left. If it is now much faster or slower than the first time, then the
  // computer was busy with something else, and the speeds can't be compared.
  const oneWorkerAfter = await measureSpeed(30);
  console.log(`1 worker again: ${oneWorkerAfter.toFixed(2)} tickets a second`);

  const result = {
    llmLatencyMs: 1000,
    ticketsPerSecond: { oneWorkerBefore, threeWorkers, oneWorkerAfter },
    crash,
  };
  const file = join(RESULTS_FOLDER, "crash-test.json");
  await mkdir(RESULTS_FOLDER, { recursive: true });
  await writeFile(file, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`Saved in ${file}`);

  if (crash.lost + crash.duplicated + crash.notDone + crash.withoutAction > 0) {
    console.error("Some tickets were lost, duplicated or not finished");
    process.exitCode = 1;
  } else if (crash.triedAgain === 0) {
    console.error("The killed workers were not classifying anything, so this proved nothing; run it again");
    process.exitCode = 1;
  } else if (Math.abs(oneWorkerAfter / oneWorkerBefore - 1) > 0.2) {
    console.error("The speed of one worker changed too much to compare it with three; run it again");
    process.exitCode = 1;
  }
} finally {
  clearInterval(keepAlive);
  await mongo.close();
  compose("down", "--volumes");
}

async function killWorkersWhileWorking(count: number) {
  const callsBefore = await countLlmCalls();
  const ids = await submitTickets(count);
  await until("a third is done", async () => (await countDone(ids)) >= count / 3);

  const workers = compose("ps", "-q", "worker").trim().split("\n").slice(0, 2);
  // SIGKILL, so that they get no chance to finish or give back their work.
  execFileSync("docker", ["kill", "--signal", "KILL", ...workers]);
  const killedAt = Date.now();
  console.log("Killed 2 of 3 workers. Waiting until the last one has finished everything...");
  await waitUntilDone(ids).catch((error: Error) => console.error(error.message));

  const saved = await incidents(db).find({ "ticket.id": { $in: ids } }).toArray();
  const timesSaved = ids.map((id) => saved.filter(({ ticket }) => ticket?.id === id).length);
  return {
    tickets: count,
    lost: timesSaved.filter((times) => times === 0).length,
    duplicated: timesSaved.filter((times) => times > 1).length,
    notDone: saved.filter(({ status }) => status !== "DONE").length,
    withoutAction: saved.filter(({ actions }) => !actions?.length || actions.some(({ sentAt }) => !sentAt)).length,
    // Those that a killed worker was classifying. Without any, the kill proved nothing.
    triedAgain: saved.filter(({ tries }) => tries > 1).length,
    llmCalls: (await countLlmCalls()) - callsBefore,
    secondsUntilAllDone: Math.round((Date.now() - killedAt) / 1000),
  };
}

// Returns how many tickets are finished in a second.
async function measureSpeed(count: number): Promise<number> {
  const startedAt = Date.now();
  await waitUntilDone(await submitTickets(count));
  return count / ((Date.now() - startedAt) / 1000);
}

async function submitTickets(count: number): Promise<string[]> {
  return Promise.all(
    Array.from({ length: count }, async (_, index) => {
      const response = await fetch(`${API}/tickets`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: `Charged twice, case ${index}`, body: "Please refund one payment." }),
      });
      if (response.status !== 202) throw new Error(`A ticket was refused: ${response.status}`);
      return ((await response.json()) as { ticketId: string }).ticketId;
    }),
  );
}

async function waitUntilDone(ids: string[]): Promise<void> {
  await until("every ticket is done", async () => (await countDone(ids)) === ids.length);
}

function countDone(ids: string[]): Promise<number> {
  return incidents(db).countDocuments({ "ticket.id": { $in: ids }, status: "DONE" });
}

async function countLlmCalls(): Promise<number> {
  return ((await (await fetch(`${LLM}/calls`)).json()) as { calls: number }).calls;
}

// Five examples that agree with the stand-in LLM, so that no ticket needs a review.
async function fillKnowledgeBase(): Promise<void> {
  await knowledgeBase(db).insertMany(
    Array.from({ length: 5 }, (_, index) => ({
      _id: `example-${index}`,
      origin: "seed" as const,
      text: "Charged twice, please refund",
      category: "billing" as const,
      priority: "P1" as const,
      embedding: Array(EMBEDDING_DIMENSIONS).fill(1 / Math.sqrt(EMBEDDING_DIMENSIONS)),
    })),
  );
  await until("the examples can be found", async () => (await countSearchable(db, "seed")) === 5);
}

async function startWorkers(count: number): Promise<void> {
  compose("up", "-d", "--no-recreate", "--scale", `worker=${count}`);
  // Each one says this once it has joined the Kafka group.
  await until("the workers are running", async () => {
    const logs = compose("logs", "worker");
    return logs.split("SignalDesk worker is running").length - 1 === count;
  });
  // And each has to load the embedding model before it can claim anything.
  await sleep(10_000);
}

async function until(what: string, isTrue: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + TIMEOUT_MS;
  while (!(await isTrue().catch(() => false))) {
    if (Date.now() > deadline) throw new Error(`Gave up waiting until ${what}`);
    await sleep(250);
  }
}

function compose(...args: string[]): string {
  return execFileSync("docker", ["compose", "-p", "signaldesk-crash-test", "-f", COMPOSE_FILE, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}
