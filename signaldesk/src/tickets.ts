import type { Db } from "mongodb";
import { z } from "zod";
import { incidents, isDuplicateKey } from "./database.js";

const requiredText = z.string("must be text").regex(/\S/, "must not be blank");

/** What a support user submits. */
export const submittedTicketSchema = z.object(
  { subject: requiredText, body: requiredText },
  "must be a JSON object with a subject and a body",
);

/** A submitted ticket with its ID, as published to Kafka. */
export const ticketSchema = submittedTicketSchema.extend({ id: z.uuid() });

export type Ticket = z.output<typeof ticketSchema>;

/** Creates the ticket's own incident. Does nothing when that incident is already open. */
export async function createTicketIncident(db: Db, ticket: Ticket, now: Date): Promise<void> {
  const { id, subject, body } = ticket;

  try {
    await incidents(db).updateOne(
      { fingerprint: id, isOpen: true },
      {
        $setOnInsert: {
          status: "NEW",
          source: "ticket",
          text: `${subject}\n\n${body}`,
          ticket,
          count: 1,
          firstSeenAt: now,
          lastSeenAt: now,
          tries: 0,
          claimableAt: now,
        },
      },
      { upsert: true },
    );
  } catch (error) {
    // Another delivery of this ticket created the incident at the same moment.
    if (!isDuplicateKey(error)) throw error;
  }
}
