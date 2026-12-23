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

  it("uses the chosen threshold when none is set", () => {
    expect(loadConfig({ ...validEnv, THRESHOLD: undefined })).toMatchObject({ threshold: 0.59 });
  });

  it.each(["", " ", "80", "-0.1", "high"])("rejects %j as a threshold", (THRESHOLD) => {
    expect(() => loadConfig({ ...validEnv, THRESHOLD })).toThrow(/THRESHOLD/);
  });

  describe("mock mode", () => {
    const secrets = {
      SLACK_WEBHOOK_URL: "https://hooks.slack.test/services/hidden",
      GITHUB_TOKEN: "hidden_token",
      GITHUB_REPO: "owner/repo",
    };

    it("is on unless it is turned off, even when the secrets are set", () => {
      expect(loadConfig(validEnv).senderSettings).toBeUndefined();
      expect(loadConfig({ ...validEnv, ...secrets }).senderSettings).toBeUndefined();
    });

    it("needs no secrets, which Compose passes on as empty values", () => {
      const empty = { SLACK_WEBHOOK_URL: "", GITHUB_TOKEN: "", GITHUB_REPO: "" };

      expect(loadConfig({ ...validEnv, ...empty, MOCK_MODE: "true" })).toMatchObject({ port: 8010 });
    });

    it("can be turned off when every secret is set", () => {
      expect(loadConfig({ ...validEnv, ...secrets, MOCK_MODE: "false" }).senderSettings).toEqual({
        slackWebhookUrl: "https://hooks.slack.test/services/hidden",
        githubToken: "hidden_token",
        githubRepo: "owner/repo",
      });
    });

    it("names every missing or invalid secret when it is off, without its value", () => {
      const env = { ...validEnv, MOCK_MODE: "false", GITHUB_TOKEN: "hidden\n", GITHUB_REPO: "hidden" };

      expect(() => loadConfig(env)).toThrow(/SLACK_WEBHOOK_URL[^]*GITHUB_TOKEN[^]*GITHUB_REPO/);
      expect(() => loadConfig(env)).not.toThrow(/hidden/);
    });

    it("rejects a webhook with a password in it, which an error could show", () => {
      const SLACK_WEBHOOK_URL = "https://user:hidden@hooks.slack.test/services";
      const env = { ...validEnv, ...secrets, SLACK_WEBHOOK_URL, MOCK_MODE: "false" };

      expect(() => loadConfig(env)).toThrow(/SLACK_WEBHOOK_URL/);
    });

    it("rejects any other value, so that a typing error can't send real messages", () => {
      expect(() => loadConfig({ ...validEnv, ...secrets, MOCK_MODE: "no" })).toThrow(/MOCK_MODE/);
    });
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
