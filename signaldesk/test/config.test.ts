import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const validEnv = {
  PORT: "8010",
  MONGODB_URI: "mongodb://signaldesk-mongodb:27017/signaldesk?directConnection=true",
  KAFKA_BROKER: "kafka:9092",
  OLLAMA_URL: "http://host.docker.internal:11434",
  OLLAMA_MODEL: "qwen3:4b-instruct",
  MODEL_CACHE_DIR: "/models",
  THRESHOLD: "0.8",
};

describe("loadConfig", () => {
  it("reads every setting from the environment", () => {
    expect(loadConfig(validEnv)).toEqual({
      port: 8010,
      mongodbUri: "mongodb://signaldesk-mongodb:27017/signaldesk?directConnection=true",
      kafkaBroker: "kafka:9092",
      ollamaUrl: "http://host.docker.internal:11434",
      ollamaModel: "qwen3:4b-instruct",
      modelCacheDir: "/models",
      threshold: 0.8,
    });
  });

  it("names every missing or invalid setting in one error", () => {
    const env = { ...validEnv, PORT: "abc", OLLAMA_URL: "not a url", OLLAMA_MODEL: undefined };

    expect(() => loadConfig(env)).toThrow(/PORT[^]*OLLAMA_URL[^]*OLLAMA_MODEL/);
  });

  it("uses a threshold of 0.7 when none is set", () => {
    expect(loadConfig({ ...validEnv, THRESHOLD: undefined })).toMatchObject({ threshold: 0.7 });
  });

  it.each(["", " ", "80", "-0.1", "high"])("rejects %j as a threshold", (THRESHOLD) => {
    expect(() => loadConfig({ ...validEnv, THRESHOLD })).toThrow(/THRESHOLD/);
  });

  it("rejects a model name without a tag, because Ollama lists models with one", () => {
    expect(() => loadConfig({ ...validEnv, OLLAMA_MODEL: "llama3.2" })).toThrow(/OLLAMA_MODEL/);
  });

  it("does not repeat a rejected value, because it may hold a secret", () => {
    const env = { ...validEnv, MONGODB_URI: "postgres://user:hunter2@db/signaldesk" };

    expect(() => loadConfig(env)).toThrow(/MONGODB_URI/);
    expect(() => loadConfig(env)).not.toThrow(/hunter2/);
  });
});
