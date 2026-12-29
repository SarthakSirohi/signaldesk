import { setTimeout as sleep } from "node:timers/promises";
import express from "express";

// Answers like Ollama, always with the same classification and after the same time. The crash test
// measures SignalDesk with it, not the LLM.
const latencyMs = Number(process.env.LATENCY_MS);
const classification = {
  reason: "A customer was charged twice.",
  category: "billing",
  priority: "P1",
  llmConfidence: 1,
};
let calls = 0;

const app = express();
app.get("/api/tags", (_req, res) => {
  res.json({ models: [{ name: "stand-in:1", digest: "stand-in" }] });
});
app.post("/api/chat", async (_req, res) => {
  calls++;
  await sleep(latencyMs);
  res.json({ message: { content: JSON.stringify(classification) } });
});
app.get("/calls", (_req, res) => {
  res.json({ calls });
});
app.listen(11434);
