import { Kafka, logLevel, Partitioners, type Producer } from "kafkajs";
import type { Ticket } from "./tickets.js";

/** The pipeline's own topic, created by its kafka-init container. */
export const LOGS_TOPIC = "logs";
export const TICKETS_TOPIC = "tickets";

/** Rejects when the broker can't be reached. */
export async function checkKafka(broker: string): Promise<void> {
  const kafka = new Kafka({
    clientId: "signaldesk-health",
    brokers: [broker],
    connectionTimeout: 2000,
    retry: { retries: 0 },
    logLevel: logLevel.NOTHING,
  });
  const admin = kafka.admin();

  try {
    await admin.connect();
    await admin.describeCluster();
  } finally {
    await admin.disconnect();
  }
}

/** Gives up within about 10 seconds, because a support user is waiting for the answer. */
export function createTicketProducer(broker: string): Producer {
  return new Kafka({
    clientId: "signaldesk-api",
    brokers: [broker],
    connectionTimeout: 2000,
    requestTimeout: 3000,
    retry: { retries: 2 },
  }).producer({ createPartitioner: Partitioners.DefaultPartitioner });
}

/** Resolves once Kafka has stored the ticket. */
export async function publishTicket(producer: Producer, ticket: Ticket): Promise<void> {
  // Does nothing when already connected. Connecting here lets the API start without Kafka.
  await producer.connect();
  await producer.send({
    topic: TICKETS_TOPIC,
    messages: [{ key: ticket.id, value: JSON.stringify(ticket) }],
  });
}

/** Creates the tickets topic. Returns false when it already exists. */
export async function createTicketsTopic(broker: string): Promise<boolean> {
  const admin = new Kafka({ clientId: "signaldesk-init", brokers: [broker] }).admin();

  await admin.connect();
  try {
    // Checked first because KafkaJS logs an error when asked to create a topic twice.
    if ((await admin.listTopics()).includes(TICKETS_TOPIC)) return false;

    return await admin.createTopics({
      topics: [{ topic: TICKETS_TOPIC, numPartitions: 3, replicationFactor: 1 }],
      waitForLeaders: true,
    });
  } finally {
    await admin.disconnect();
  }
}
