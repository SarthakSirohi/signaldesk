import { z } from "zod";
import { loadConfig } from "./config.js";
import { askForJson, getModelMemory } from "./ollama.js";

// Makes one real LLM call, then shows whether the model fits on the GPU.
// Run it with: docker compose run --rm signaldesk-api node dist/checkModel.js
const config = loadConfig(process.env);

const answerSchema = z.object({
  category: z.enum(["billing", "auth", "bug", "outage", "feature_request", "other"]),
  priority: z.enum(["P0", "P1", "P2", "P3"]),
  reason: z.string(),
});

const startedAt = Date.now();
const answer = await askForJson(
  config,
  answerSchema,
  "Classify this support ticket. P0 is most urgent and P3 is least urgent.\n\n" +
    "Subject: Charged twice\nBody: My card was charged twice for this month's invoice.",
);
console.log(`Model: ${config.ollamaModel}`);
console.log(`Reply after ${((Date.now() - startedAt) / 1000).toFixed(1)} s, matches the schema:`);
console.log(answer);

const memory = await getModelMemory(config);
if (!memory) throw new Error("The model is no longer loaded, so its GPU use is unknown");

const gpuPercent = Math.round((memory.gpuBytes / memory.totalBytes) * 100);
const gib = (bytes: number) => (bytes / 1024 ** 3).toFixed(2);
console.log(`Memory: ${gib(memory.gpuBytes)} of ${gib(memory.totalBytes)} GiB on the GPU (${gpuPercent}%)`);
console.log(
  memory.gpuBytes >= memory.totalBytes
    ? "The model fits on the GPU."
    : "The model does NOT fully fit on the GPU; the rest runs on the CPU.",
);
