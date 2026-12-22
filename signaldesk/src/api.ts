import express from "express";
import { MongoClient, ObjectId, type WithId } from "mongodb";
import { z } from "zod";
import { loadConfig } from "./config.js";
import { type Incident, INCIDENT_STATUSES, incidents } from "./database.js";
import { dependencyChecks } from "./dependencies.js";
import { getHealth } from "./health.js";

const config = loadConfig(process.env);
const mongo = new MongoClient(config.mongodbUri);
const checks = dependencyChecks(config, mongo);

const listQuerySchema = z.object({ status: z.enum(INCIDENT_STATUSES).optional() });

const app = express();

// Always 200 while the API itself runs: the body says which dependency is down.
app.get("/health", async (_req, res) => {
  res.json(await getHealth(checks));
});

app.get("/incidents", async (req, res) => {
  const query = listQuerySchema.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: `status must be one of: ${INCIDENT_STATUSES.join(", ")}` });
    return;
  }

  const { status } = query.data;
  const found = await incidents(mongo.db())
    .find(status ? { status } : {})
    .sort({ lastSeenAt: -1 })
    .toArray();
  res.json(found.map(toResponse));
});

app.get("/incidents/:id", async (req, res) => {
  const { id } = req.params;
  const incident = ObjectId.isValid(id)
    ? await incidents(mongo.db()).findOne({ _id: new ObjectId(id) })
    : null;

  if (!incident) {
    res.status(404).json({ error: "Incident not found" });
    return;
  }
  res.json(toResponse(incident));
});

function toResponse({ _id, ...incident }: WithId<Incident>) {
  return { id: _id, ...incident };
}

const server = app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`SignalDesk API is running on port ${config.port}`);
});

process.once("SIGTERM", () => {
  server.close(() => void mongo.close());
});
