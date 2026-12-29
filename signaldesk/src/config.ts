import { z } from "zod";
import type { SenderSettings } from "./senders.js";

// Chosen with: npm run threshold. Also change it in docker-compose.yml and .env.example.
export const DEFAULT_THRESHOLD = 0.89;

const settingsSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535),
  MONGODB_URI: z.string().regex(/^mongodb:\/\//, "must start with mongodb://"),
  KAFKA_BROKER: z.string().regex(/^[^\s:]+:\d+$/, "must look like host:port"),
  OLLAMA_URL: z.url({ protocol: /^https?$/ }),
  OLLAMA_MODEL: z.string().regex(/^[^\s:]+:[^\s:]+$/, "must be name:tag, as shown by: ollama list"),
  MODEL_CACHE_DIR: z.string().min(1),
  // An empty value is an error: read as the number 0, it would let every incident skip review.
  THRESHOLD: z.string().regex(/\S/).pipe(z.coerce.number<string>().min(0).max(1)).default(DEFAULT_THRESHOLD),
  MOCK_MODE: z.enum(["true", "false"]).default("true"),
});

// Only needed, and only checked, outside mock mode.
const senderSettingsSchema = z.object({
  // Without a user name and password, because fetch would show those in its error.
  SLACK_WEBHOOK_URL: z.url({ protocol: /^https$/ }).regex(/^[^@]+$/, "must not contain @"),
  // Any other character, such as a line break, would make fetch show the token in its error.
  GITHUB_TOKEN: z.string().regex(/^\w+$/, "must be a GitHub token"),
  GITHUB_REPO: z.string().regex(/^[\w.-]+\/[\w.-]+$/, "must look like owner/name"),
});

export interface Config {
  port: number;
  mongodbUri: string;
  kafkaBroker: string;
  ollamaUrl: string;
  ollamaModel: string;
  // Where the embedding model's files are kept between restarts.
  modelCacheDir: string;
  // The final confidence below which an incident needs review.
  threshold: number;
  // Absent in mock mode, which records messages instead of sending them.
  senderSettings?: SenderSettings;
}

// Reads the settings, or throws one error that names every bad one.
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = settingsSchema.safeParse(env);
  // Checked separately from the result above, so that one error names every problem.
  const senders = env.MOCK_MODE === "false" ? senderSettingsSchema.safeParse(env) : undefined;

  if (!result.success || senders?.success === false) {
    // Only names and reasons are shown: the values may be secrets.
    const issues = [...(result.error?.issues ?? []), ...(senders?.error?.issues ?? [])];
    const problems = issues.map(({ path, message }) => `  ${path.join(".")}: ${message}`);
    throw new Error(`Invalid settings:\n${problems.join("\n")}`);
  }

  const settings = result.data;
  return {
    port: settings.PORT,
    mongodbUri: settings.MONGODB_URI,
    kafkaBroker: settings.KAFKA_BROKER,
    ollamaUrl: settings.OLLAMA_URL,
    ollamaModel: settings.OLLAMA_MODEL,
    modelCacheDir: settings.MODEL_CACHE_DIR,
    threshold: settings.THRESHOLD,
    ...(senders && {
      senderSettings: {
        slackWebhookUrl: senders.data.SLACK_WEBHOOK_URL,
        githubToken: senders.data.GITHUB_TOKEN,
        githubRepo: senders.data.GITHUB_REPO,
      },
    }),
  };
}
