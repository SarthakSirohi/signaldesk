import { z } from "zod";
import type { Config } from "./config.js";
import { request } from "./http.js";

export type OllamaConfig = Pick<Config, "ollamaUrl" | "ollamaModel">;

const LLM_TIMEOUT_MS = 2 * 60 * 1000;
const INFO_TIMEOUT_MS = 3000;
const CONTEXT_TOKENS = 4096;

const modelListSchema = z.object({ models: z.array(z.object({ name: z.string(), digest: z.string() })) });
const chatReplySchema = z.object({ message: z.object({ content: z.string() }) });
const loadedModelsSchema = z.object({
  models: z.array(z.object({ name: z.string(), size: z.number(), size_vram: z.number() })),
});

/**
 * Rejects when Ollama can't be reached or doesn't have the configured model. Otherwise returns the
 * model's digest, which identifies its exact version.
 */
export async function checkOllama(config: OllamaConfig): Promise<string> {
  const { models } = modelListSchema.parse(await callOllama(config, "/api/tags", INFO_TIMEOUT_MS));

  const model = models.find(({ name }) => name === config.ollamaModel);
  if (!model) {
    throw new Error(
      `Ollama is running but has no model named ${config.ollamaModel}; run: ollama pull ${config.ollamaModel}`,
    );
  }
  return model.digest;
}

/** The LLM answered, but not with what was asked. Any other error means that it did not answer. */
export class InvalidReplyError extends Error {}

/** Everything that shapes the LLM's answer. The schema also validates it, in parseReply. */
export function createChatRequest(
  config: OllamaConfig,
  schema: z.ZodType,
  prompt: { instructions: string; input: string },
) {
  return {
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
}

/** Sends a chat request and returns the text of the reply. */
export async function askLlm(
  config: OllamaConfig,
  chatRequest: ReturnType<typeof createChatRequest>,
  stopping?: AbortSignal,
): Promise<string> {
  const reply = await callOllama(config, "/api/chat", LLM_TIMEOUT_MS, chatRequest, stopping);
  return chatReplySchema.parse(reply).message.content;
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
    throw new InvalidReplyError("The LLM's reply is not valid JSON");
  }

  const result = schema.safeParse(reply);
  if (!result.success) {
    const problems = result.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`);
    throw new InvalidReplyError(`The LLM's reply is invalid: ${problems.join("; ")}`);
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
  const url = new URL(path, config.ollamaUrl);
  const response = await request(`Ollama at ${config.ollamaUrl}`, url, {
    method: body ? "POST" : "GET",
    body: body && JSON.stringify(body),
    signal: stopping ? AbortSignal.any([timeout, stopping]) : timeout,
  });
  return response.json();
}
