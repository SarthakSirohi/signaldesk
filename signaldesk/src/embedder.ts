import { env, pipeline } from "@huggingface/transformers";
import type { Embed } from "./knowledgeBase.js";

// The version of BAAI/bge-small-en-v1.5 that runs in Node.js, fixed so that embeddings stay comparable.
const MODEL = "Xenova/bge-small-en-v1.5";
const REVISION = "ea104dacec62c0de699686887e3f920caeb4f3e3";

/** Loads the embedding model, which runs on the CPU. Only the first time downloads its files. */
export async function loadEmbedder(cacheDir: string): Promise<Embed> {
  env.cacheDir = cacheDir;
  const extract = await pipeline("feature-extraction", MODEL, { revision: REVISION, dtype: "fp32" });

  return async (text) => {
    // The model was trained to use its first token as the meaning of the whole text.
    const output = await extract(text, { pooling: "cls", normalize: true });
    return Array.from(output.data as Float32Array);
  };
}
