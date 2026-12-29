import type { Db } from "mongodb";
import { z } from "zod";
import { incidents, isDuplicateKey, newIncidentFields } from "./database.js";

const requiredText = z.string("must be text").regex(/\S/, "must not be blank");

// What a support user submits.
export const submittedTicketSchema = z.object(
  { subject: requiredText, body: requiredText },
  "must be a JSON object with a subject and a body",
);

// A submitted ticket with its ID, as published to Kafka.
export const ticketSchema = submittedTicketSchema.extend({ id: z.uuid() });

export type Ticket = z.output<typeof ticketSchema>;

// Creates the ticket's own incident. Does nothing when it already exists, even if it has closed,
// because Kafka can deliver a ticket again at any time.
export async function createTicketIncident(db: Db, ticket: Ticket, now: Date): Promise<void> {
  const { id, subject, body } = ticket;

  try {
    await incidents(db).updateOne(
      { "ticket.id": id },
      {
        $setOnInsert: {
          ...newIncidentFields(now),
          fingerprint: id,
          isOpen: true,
          source: "ticket",
          text: `${subject}\n\n${body}`,
          "ticket.subject": subject,
          "ticket.body": body,
          count: 1,
          lastSeenAt: now,
        },
      },
      { upsert: true },
    );
  } catch (error) {
    // Another delivery of this ticket created the incident at the same moment.
    if (!isDuplicateKey(error)) throw error;
  }
}
