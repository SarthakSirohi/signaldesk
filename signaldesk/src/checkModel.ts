import { createClassifier } from "./classifier.js";
import { loadConfig } from "./config.js";
import { getModelMemory } from "./ollama.js";

// Makes one real LLM call, then shows whether the model fits on the GPU.
// Run it with: docker compose run --rm signaldesk-api node dist/checkModel.js
const config = loadConfig(process.env);

const startedAt = Date.now();
const classification = await createClassifier(config)(
  "Charged twice\n\nMy card was charged twice for this month's invoice.",
);
console.log(`Model: ${config.ollamaModel}`);
console.log(`Reply after ${((Date.now() - startedAt) / 1000).toFixed(1)} s, matches the schema:`);
console.log(classification);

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
