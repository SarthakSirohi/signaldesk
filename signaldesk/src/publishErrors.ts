import { randomInt, randomUUID } from "node:crypto";
import { Kafka, Partitioners } from "kafkajs";
import { loadConfig } from "./config.js";
import { LOGS_TOPIC } from "./kafka.js";

// Publishes realistic error logs, because real ones are rare. The pipeline stores them too.
// Run it with: docker compose run --rm signaldesk-api node dist/publishErrors.js
const config = loadConfig(process.env);

const randomIp = () => `10.0.${randomInt(256)}.${randomInt(1, 255)}`;

const databaseTimeout = () =>
  `Database query timed out after ${randomInt(5000, 9000)} ms (connection ${randomUUID()})`;
const paymentFailed = () =>
  `Payment for order ${randomInt(10000, 99999)} failed: gateway ${randomIp()} returned 502`;
const tokenRejected = () =>
  `Token rejected for user ${randomUUID()}: expired at ${new Date(Date.now() - randomInt(3_600_000)).toISOString()}`;
const diskFull = () => "Cannot write to /var/log/app.log: no space left on device";

// Each line becomes one incident, because its errors differ only in changing details.
const plan = [
  { machine: "orders-api-1", count: 40, error: databaseTimeout },
  { machine: "orders-api-2", count: 15, error: databaseTimeout },
  { machine: "payments-api-1", count: 8, error: paymentFailed },
  { machine: "auth-api-1", count: 3, error: tokenRejected },
  { machine: "orders-api-1", count: 1, error: diskFull },
];

const bursts = plan.map(({ machine, count, error }) => ({
  machine,
  texts: Array.from({ length: count }, error),
}));
const errorLogs = bursts.flatMap(({ machine, texts }) => texts.map((text) => ({ machine, text })));

const producer = new Kafka({
  clientId: "signaldesk-publish-errors",
  brokers: [config.kafkaBroker],
}).producer({ createPartitioner: Partitioners.DefaultPartitioner });

await producer.connect();
try {
  await producer.send({
    topic: LOGS_TOPIC,
    messages: errorLogs.map(({ machine, text }) => {
      const requestId = randomUUID();
      return {
        key: requestId,
        value: JSON.stringify({
          message: text,
          level: "ERROR",
          machine_id: machine,
          request_id: requestId,
          timestamp: new Date().toISOString(),
        }),
      };
    }),
  });
} finally {
  await producer.disconnect();
}

console.log(`Published ${errorLogs.length} error logs, which belong to ${bursts.length} incidents:`);
for (const { machine, texts } of bursts) {
  console.log(`  ${texts.length} x ${machine}, such as: ${texts[0]}`);
}
