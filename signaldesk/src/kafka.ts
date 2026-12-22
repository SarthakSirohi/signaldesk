import { Kafka, logLevel } from "kafkajs";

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
