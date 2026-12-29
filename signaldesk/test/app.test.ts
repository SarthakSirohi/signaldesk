import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { incidents } from "../src/database.js";
import { processNextIncident } from "../src/processing.js";
import { createTicketIncident, type Ticket } from "../src/tickets.js";
import { useTestDatabase } from "./testDatabase.js";

const db = useTestDatabase("app");
const published: Ticket[] = [];
let kafkaIsDown = false;
let server: Server;

beforeAll(async () => {
  const app = createApp({
    db,
    publishTicket: async (ticket) => {
      if (kafkaIsDown) throw new Error("Kafka is down");
      published.push(ticket);
    },
    getHealth: async () => ({ status: "ok", dependencies: {} }),
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
});
beforeEach(() => {
  published.length = 0;
  kafkaIsDown = false;
});
afterAll(() => {
  server.close();
});

// Calls the API and returns the status with the body.
async function call(path: string, body?: unknown) {
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  // Any, because each test checks the parts that it needs.
  return { status: response.status, body: (await response.json()) as any };
}

async function addIncident(id: string, needsReview = true): Promise<string> {
  await createTicketIncident(db, { id, subject: "Help", body: id }, new Date());
  await processNextIncident(db, async () => ({
    classification: { category: "other", priority: "P3", llmConfidence: 0.9, reason: "Unclear." },
    examples: [],
    agreement: 0,
    finalConfidence: 0.45,
    needsReview,
  }));
  return String((await incidents(db).findOne({ "ticket.id": id }))?._id);
}

describe("POST /tickets", () => {
  it("publishes the ticket and answers with its ID", async () => {
    const { status, body } = await call("/tickets", { subject: "Hi", body: "Help me" });

    expect(status).toBe(202);
    expect(published).toEqual([{ id: body.ticketId, subject: "Hi", body: "Help me" }]);
  });

  it("refuses an incomplete ticket and says what is missing", async () => {
    expect(await call("/tickets", { subject: " " })).toEqual({
      status: 400,
      body: { error: "subject must not be blank; body must be text" },
    });
    expect(published).toEqual([]);
  });

  it("does not claim success when Kafka did not confirm", async () => {
    kafkaIsDown = true;

    expect((await call("/tickets", { subject: "Hi", body: "Help" })).status).toBe(503);
  });

  it("answers with JSON when the request is not valid JSON", async () => {
    const { status, body } = await call("/tickets", "{oops");

    expect(status).toBe(400);
    expect(body.error).toMatch(/JSON/);
  });
});

describe("GET /incidents", () => {
  it("returns a page with the total", async () => {
    for (const id of ["1", "2", "3"]) await addIncident(id);

    const { body } = await call("/incidents?limit=2&offset=2");

    expect(body).toMatchObject({ total: 3, limit: 2, offset: 2 });
    expect(body.incidents).toHaveLength(1);
  });

  it("filters by status", async () => {
    await addIncident("review");
    await addIncident("done", false);

    const { body } = await call("/incidents?status=DONE");

    expect(body.total).toBe(1);
    expect(body.incidents[0].ticket.id).toBe("done");
  });

  it.each(["status=OPEN", "limit=0", "limit=101", "limit=x", "limit=", "offset=-1", "limit=1&limit=2"])(
    "refuses ?%s",
    async (query) => {
      expect((await call(`/incidents?${query}`)).status).toBe(400);
    },
  );
});

describe("one incident", () => {
  it("is not found when the ID is unknown or malformed", async () => {
    expect((await call("/incidents/nonsense")).status).toBe(404);
    expect((await call("/incidents/0123456789abcdef01234567")).status).toBe(404);
  });

  it("can be reviewed once, and then no more", async () => {
    const id = await addIncident("1");

    const first = await call(`/incidents/${id}/review`, { category: "billing" });
    const second = await call(`/incidents/${id}/review`, {});

    expect(first).toMatchObject({ status: 200, body: { id, review: { category: "billing" } } });
    expect(second.status).toBe(409);
  });

  it("refuses a misspelt correction instead of approving", async () => {
    const id = await addIncident("1");

    expect((await call(`/incidents/${id}/review`, { categry: "billing" })).status).toBe(400);
    expect((await call(`/incidents/${id}`)).body.status).toBe("NEEDS_REVIEW");
  });
});
