import { z } from "zod";
import type { Config } from "./config.js";

export type OllamaConfig = Pick<Config, "ollamaUrl" | "ollamaModel">;

const LLM_TIMEOUT_MS = 2 * 60 * 1000;
const INFO_TIMEOUT_MS = 3000;
const CONTEXT_TOKENS = 4096;

const modelListSchema = z.object({ models: z.array(z.object({ name: z.string() })) });
const chatReplySchema = z.object({ message: z.object({ content: z.string() }) });
const loadedModelsSchema = z.object({
  models: z.array(z.object({ name: z.string(), size: z.number(), size_vram: z.number() })),
});

/** Rejects when Ollama can't be reached or doesn't have the configured model. */
export async function checkOllama(config: OllamaConfig): Promise<void> {
  const { models } = modelListSchema.parse(await callOllama(config, "/api/tags", INFO_TIMEOUT_MS));

  if (!models.some((model) => model.name === config.ollamaModel)) {
    throw new Error(
      `Ollama is running but has no model named ${config.ollamaModel}; run: ollama pull ${config.ollamaModel}`,
    );
  }
}

/** Asks the LLM for JSON. The one schema both shapes the reply and validates it. */
export async function askForJson<Schema extends z.ZodType>(
  config: OllamaConfig,
  schema: Schema,
  prompt: { instructions: string; input: string },
  stopping?: AbortSignal,
): Promise<z.output<Schema>> {
  const request = {
    model: config.ollamaModel,
    messages: [
      { role: "system", content: prompt.instructions },
      { role: "user", content: prompt.input },
    ],
    format: z.toJSONSchema(schema),
    stream: false,
    think: false,
    options: { temperature: 0, num_ctx: CONTEXT_TOKENS },
  };
  const reply = await callOllama(config, "/api/chat", LLM_TIMEOUT_MS, request, stopping);

  return parseReply(schema, chatReplySchema.parse(reply).message.content);
}

/** Validates the text of an LLM reply, or throws an error that names every problem. */
export function parseReply<Schema extends z.ZodType>(
  schema: Schema,
  content: string,
): z.output<Schema> {
  let reply: unknown;
  try {
    reply = JSON.parse(content);
  } catch {
    throw new Error("The LLM's reply is not valid JSON");
  }

  const result = schema.safeParse(reply);
  if (!result.success) {
    const problems = result.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`);
    throw new Error(`The LLM's reply is invalid: ${problems.join("; ")}`);
  }
  return result.data;
}

/** The memory used by the loaded model, or undefined when it isn't loaded. */
export async function getModelMemory(
  config: OllamaConfig,
): Promise<{ totalBytes: number; gpuBytes: number } | undefined> {
  const { models } = loadedModelsSchema.parse(await callOllama(config, "/api/ps", INFO_TIMEOUT_MS));
  const model = models.find(({ name }) => name === config.ollamaModel);

  return model && { totalBytes: model.size, gpuBytes: model.size_vram };
}

async function callOllama(
  config: OllamaConfig,
  path: string,
  timeoutMs: number,
  body?: object,
  stopping?: AbortSignal,
): Promise<unknown> {
  const timeout = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetch(new URL(path, config.ollamaUrl), {
      method: body ? "POST" : "GET",
      body: body && JSON.stringify(body),
      signal: stopping ? AbortSignal.any([timeout, stopping]) : timeout,
    });
  } catch (error) {
    // fetch only says "fetch failed"; the useful reason is in its cause.
    const cause = error instanceof Error && error.cause ? error.cause : error;
    throw new Error(`Cannot reach Ollama at ${config.ollamaUrl} (${errorReason(cause)})`);
  }

  if (!response.ok) {
    throw new Error(`Ollama answered ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

function errorReason(cause: unknown): string {
  if (!(cause instanceof Error)) return String(cause);
  // Network errors have a code such as ECONNREFUSED. A timeout only has a number, which says nothing.
  const { code } = cause as NodeJS.ErrnoException;
  return typeof code === "string" ? code : cause.message;
}
