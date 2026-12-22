import { type Consumer, Kafka } from "kafkajs";
import type { Db } from "mongodb";
import { z } from "zod";
import { type ErrorLog, groupErrorLog } from "./grouping.js";
import { LOGS_TOPIC, TICKETS_TOPIC } from "./kafka.js";
import { createTicketIncident, type Ticket, ticketSchema } from "./tickets.js";

// Its own group, so the pipeline's consumer still receives every log.
const CONSUMER_GROUP = "signaldesk-worker";

const notBlank = z.string().regex(/\S/, "must not be blank");

// The same rules as the pipeline's own consumer.
const logSchema = z.object({
  message: notBlank,
  level: z.enum(["DEBUG", "INFO", "WARN", "ERROR"]),
  machine_id: notBlank,
  request_id: notBlank,
  timestamp: z.union([z.string(), z.number()]).pipe(z.coerce.date()),
});

/** Turns error logs and tickets from Kafka into incidents until the returned consumer is disconnected. */
export async function startIntake(broker: string, db: Db): Promise<Consumer> {
  const consumer = new Kafka({ clientId: "signaldesk-worker", brokers: [broker] }).consumer({
    groupId: CONSUMER_GROUP,
  });

  await consumer.connect();
  // The first start skips old logs but reads every ticket, because each one is a waiting customer.
  // Later starts continue from the group's saved position.
  await consumer.subscribe({ topic: LOGS_TOPIC, fromBeginning: false });
  await consumer.subscribe({ topic: TICKETS_TOPIC, fromBeginning: true });

  await consumer.run({
    eachMessage: async ({ topic, partition, message }) => {
      let signal: ErrorLog | Ticket | undefined;
      try {
        signal = topic === TICKETS_TOPIC ? readTicket(message.value) : readErrorLog(message.value);
      } catch (error) {
        const reason = error instanceof z.ZodError ? z.prettifyError(error) : String(error);
        console.warn(`Skipped invalid message ${topic}/${partition}/${message.offset}: ${reason}`);
        return;
      }
      if (!signal) return;

      // Quiet time is measured by arrival, not by the log's own timestamp: partitions arrive out
      // of order. After worker downtime, waiting logs therefore all count as arriving now.
      // A database error is not caught, so KafkaJS delivers the message again.
      if ("machine" in signal) await groupErrorLog(db, signal, new Date());
      else await createTicketIncident(db, signal, new Date());
    },
  });

  return consumer;
}

/** Returns undefined for a valid log at another level, and throws when the log is invalid. */
function readErrorLog(value: Buffer | null): ErrorLog | undefined {
  const log = logSchema.parse(readJson(value));
  return log.level === "ERROR" ? { machine: log.machine_id, text: log.message } : undefined;
}

/** Throws when the ticket is invalid. */
function readTicket(value: Buffer | null): Ticket {
  return ticketSchema.parse(readJson(value));
}

function readJson(value: Buffer | null): unknown {
  if (value === null) throw new Error("the message is empty");
  return JSON.parse(value.toString());
}
