import { randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler, type Express } from "express";
import type { Db, WithId } from "mongodb";
import { z } from "zod";
import { findIncident, type Incident, INCIDENT_STATUSES, listIncidents } from "./database.js";
import type { Health } from "./health.js";
import { reviewIncident, submittedReviewSchema } from "./review.js";
import { getStats } from "./stats.js";
import { submittedTicketSchema, type Ticket } from "./tickets.js";

export interface AppParts {
  db: Db;
  // Resolves once the ticket is safely stored, and rejects when that is not certain.
  publishTicket: (ticket: Ticket) => Promise<void>;
  getHealth: () => Promise<Health<string>>;
  // The folder with the built dashboard. Without it, there is only the API.
  dashboardFolder?: string;
}

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 50;

const wholeNumber = (min: number, max: number) => {
  const message = `must be a whole number from ${min} to ${max}`;
  return z.string(message).regex(/^\d+$/, message).transform(Number).refine((n) => n >= min && n <= max, message);
};
const listQuerySchema = z.object({
  status: z
    .enum(INCIDENT_STATUSES, `must be one of: ${INCIDENT_STATUSES.join(", ")}`)
    .optional(),
  limit: wholeNumber(1, MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  offset: wholeNumber(0, 1_000_000).default(0),
});

// Creates the API, without starting it.
export function createApp({ db, publishTicket, getHealth, dashboardFolder }: AppParts): Express {
  const app = express();
  // Not strict, so that JSON such as "hi" reaches our own validation and its clearer message.
  app.use(express.json({ strict: false }));

  // Always 200 while the API itself runs: the body says which dependency is down.
  app.get("/health", async (_req, res) => {
    res.json(await getHealth());
  });

  app.post("/tickets", async (req, res) => {
    const submitted = submittedTicketSchema.safeParse(req.body);
    if (!submitted.success) {
      res.status(400).json({ error: problemsOf(submitted.error, "the ticket") });
      return;
    }

    const ticket = { id: randomUUID(), ...submitted.data };
    try {
      await publishTicket(ticket);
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
      res.status(400).json({ error: problemsOf(query.error, "the query") });
      return;
    }

    const { limit, offset } = query.data;
    const page = await listIncidents(db, query.data);
    res.json({ incidents: page.incidents.map(toResponse), total: page.total, limit, offset });
  });

  app.get("/incidents/:id", async (req, res) => {
    const incident = await findIncident(db, req.params.id);
    if (!incident) {
      res.status(404).json({ error: "Incident not found" });
      return;
    }
    res.json(toResponse(incident));
  });

  app.post("/incidents/:id/review", async (req, res) => {
    const submitted = submittedReviewSchema.safeParse(req.body);
    if (!submitted.success) {
      res.status(400).json({ error: problemsOf(submitted.error, "the review") });
      return;
    }

    const result = await reviewIncident(db, req.params.id, submitted.data, new Date());
    switch (result.outcome) {
      case "reviewed":
        // The worker carries out the actions and adds the knowledge base entry a moment later.
        res.json(toResponse(result.incident));
        return;
      case "not found":
        res.status(404).json({ error: "Incident not found" });
        return;
      case "not reviewable":
        res.status(409).json({
          error: `Only NEEDS_REVIEW and FAILED incidents can be reviewed, and this one is ${result.status}`,
        });
        return;
      case "incomplete":
        res.status(400).json({
          error: "This incident has no classification, so give both a category and a priority",
        });
    }
  });

  app.get("/stats", async (_req, res) => {
    res.json(await getStats(db));
  });

  if (dashboardFolder) app.use(express.static(dashboardFolder));

  app.use(handleError);
  return app;
}

function problemsOf(error: z.ZodError, whole: string): string {
  return error.issues
    .map(({ path, message }) => `${path.join(".") || whole} ${message}`)
    .join("; ");
}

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
