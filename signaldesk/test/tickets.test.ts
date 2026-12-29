import { describe, expect, it } from "vitest";
import { incidents } from "../src/database.js";
import { closeQuietIncidents } from "../src/grouping.js";
import { createTicketIncident } from "../src/tickets.js";
import { useTestDatabase } from "./testDatabase.js";

const db = useTestDatabase("tickets");
const allIncidents = () => incidents(db).find({}, { projection: { _id: 0 } }).toArray();

const start = new Date("2026-12-23T10:00:00Z");
const chargedTwice = { subject: "Charged twice", body: "My card was charged twice this month." };

describe("createTicketIncident", () => {
  it("creates an incident that keeps the ticket's ID, subject and body", async () => {
    await createTicketIncident(db, { id: "ticket-1", ...chargedTwice }, start);

    expect(await allIncidents()).toEqual([
      {
        fingerprint: "ticket-1",
        isOpen: true,
        status: "NEW",
        source: "ticket",
        text: "Charged twice\n\nMy card was charged twice this month.",
        ticket: {
          id: "ticket-1",
          subject: "Charged twice",
          body: "My card was charged twice this month.",
        },
        count: 1,
        firstSeenAt: start,
        lastSeenAt: start,
        tries: 0,
        claimableAt: start,
      },
    ]);
  });

  it("creates two incidents for two tickets with identical text", async () => {
    await createTicketIncident(db, { id: "ticket-1", ...chargedTwice }, start);
    await createTicketIncident(db, { id: "ticket-2", ...chargedTwice }, start);

    const found = await allIncidents();
    expect(found.map(({ ticket, count }) => `${ticket?.id}: ${count}`).sort()).toEqual([
      "ticket-1: 1",
      "ticket-2: 1",
    ]);
  });

  it("changes nothing when a ticket is delivered again while its incident is open", async () => {
    const ticket = { id: "ticket-1", ...chargedTwice };
    await createTicketIncident(db, ticket, start);
    await createTicketIncident(db, ticket, new Date(start.getTime() + 60_000));

    expect(await allIncidents()).toMatchObject([{ count: 1, lastSeenAt: start }]);
  });

  it("changes nothing when a ticket is delivered again after its incident closed", async () => {
    const ticket = { id: "ticket-1", ...chargedTwice };
    const later = new Date(start.getTime() + 10 * 60_000);
    await createTicketIncident(db, ticket, start);
    await closeQuietIncidents(db, later);

    await createTicketIncident(db, ticket, later);

    expect(await allIncidents()).toMatchObject([{ isOpen: false, count: 1, lastSeenAt: start }]);
  });

  it("creates one incident when the same ticket is delivered many times at once", async () => {
    const ticket = { id: "ticket-1", ...chargedTwice };
    await Promise.all(Array.from({ length: 20 }, () => createTicketIncident(db, ticket, start)));

    expect(await allIncidents()).toMatchObject([{ count: 1 }]);
  });

  it("creates an incident that closes after 5 quiet minutes, like any other", async () => {
    await createTicketIncident(db, { id: "ticket-1", ...chargedTwice }, start);

    await closeQuietIncidents(db, new Date(start.getTime() + 5 * 60_000));

    expect(await allIncidents()).toMatchObject([{ isOpen: false, status: "NEW" }]);
  });
});
