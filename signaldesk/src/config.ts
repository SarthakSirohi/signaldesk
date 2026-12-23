import { z } from "zod";

const settingsSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535),
  MONGODB_URI: z.string().regex(/^mongodb:\/\//, "must start with mongodb://"),
  KAFKA_BROKER: z.string().regex(/^[^\s:]+:\d+$/, "must look like host:port"),
  OLLAMA_URL: z.url({ protocol: /^https?$/ }),
  OLLAMA_MODEL: z.string().regex(/^[^\s:]+:[^\s:]+$/, "must be name:tag, as shown by: ollama list"),
  MODEL_CACHE_DIR: z.string().min(1),
  // An empty value is an error: read as the number 0, it would let every incident skip review.
  THRESHOLD: z.string().regex(/\S/).pipe(z.coerce.number<string>().min(0).max(1)).default(0.7),
});

export interface Config {
  port: number;
  mongodbUri: string;
  kafkaBroker: string;
  ollamaUrl: string;
  ollamaModel: string;
  /** Where the embedding model's files are kept between restarts. */
  modelCacheDir: string;
  /** The final confidence below which an incident needs review. */
  threshold: number;
}

/** Reads the settings, or throws one error that names every bad one. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = settingsSchema.safeParse(env);

  if (!result.success) {
    // Only names and reasons are shown: the values may be secrets.
    const problems = result.error.issues.map(
      (issue) => `  ${issue.path.join(".")}: ${issue.message}`,
    );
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
  };
}
