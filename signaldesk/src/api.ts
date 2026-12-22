import { randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler } from "express";
import { MongoClient, ObjectId, type WithId } from "mongodb";
import { z } from "zod";
import { loadConfig } from "./config.js";
import { type Incident, INCIDENT_STATUSES, incidents } from "./database.js";
import { dependencyChecks } from "./dependencies.js";
import { getHealth } from "./health.js";
import { createTicketProducer, publishTicket } from "./kafka.js";
import { submittedTicketSchema } from "./tickets.js";

const config = loadConfig(process.env);
const mongo = new MongoClient(config.mongodbUri);
const ticketProducer = createTicketProducer(config.kafkaBroker);
const checks = dependencyChecks(config, mongo);

const listQuerySchema = z.object({ status: z.enum(INCIDENT_STATUSES).optional() });

const app = express();
// Not strict, so that JSON such as "hi" reaches our own validation and its clearer message.
app.use(express.json({ strict: false }));

// Always 200 while the API itself runs: the body says which dependency is down.
app.get("/health", async (_req, res) => {
  res.json(await getHealth(checks));
});

app.post("/tickets", async (req, res) => {
  const submitted = submittedTicketSchema.safeParse(req.body);
  if (!submitted.success) {
    const problems = submitted.error.issues.map(
      ({ path, message }) => `${path.join(".") || "the ticket"} ${message}`,
    );
    res.status(400).json({ error: problems.join("; ") });
    return;
  }

  const ticket = { id: randomUUID(), ...submitted.data };
  try {
    await publishTicket(ticketProducer, ticket);
  } catch (error) {
    console.error("Could not publish a ticket:", error);
    // Kafka may have stored it without answering, so this must not claim that it is lost.
    res.status(503).json({ error: "The ticket may not have been saved, please try again" });
    return;
  }
  // 202: the worker creates the incident a moment later.
  res.status(202).json({ ticketId: ticket.id });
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

// Express would otherwise answer with an HTML page, such as when the request is not valid JSON.
const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);

  const isClientError = error.status >= 400 && error.status < 500;
  if (!isClientError) console.error("Request failed:", error);
  res
    .status(isClientError ? error.status : 500)
    .json({ error: isClientError ? error.message : "Internal server error" });
};
app.use(handleError);

const server = app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`SignalDesk API is running on port ${config.port}`);
});

process.once("SIGTERM", () => {
  server.close(() => void Promise.all([ticketProducer.disconnect(), mongo.close()]));
});
