import type { MongoClient } from "mongodb";
import type { Config } from "./config.js";
import type { Check } from "./health.js";
import { checkKafka } from "./kafka.js";
import { checkOllama } from "./ollama.js";

/** The checks shared by the API and the worker. */
export function dependencyChecks(
  config: Config,
  mongo: MongoClient,
): Record<"mongodb" | "kafka" | "ollama", Check> {
  return {
    mongodb: async () => {
      await mongo.db().command({ ping: 1 }, { timeoutMS: 3000 });
    },
    kafka: () => checkKafka(config.kafkaBroker),
    ollama: async () => {
      await checkOllama(config);
    },
  };
}
