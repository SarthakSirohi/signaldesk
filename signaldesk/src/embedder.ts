import { env, pipeline } from "@huggingface/transformers";
import type { Embed } from "./knowledgeBase.js";

// The version of BAAI/bge-small-en-v1.5 that runs in Node.js. Don't set a revision: the library
// looks for one file without it, so a saved model would no longer load offline.
export const EMBEDDING_MODEL = "Xenova/bge-small-en-v1.5";

/** Loads the embedding model, which runs on the CPU. Only the first time needs the internet. */
export async function loadEmbedder(cacheDir: string): Promise<Embed> {
  env.cacheDir = cacheDir;
  const extract = await pipeline("feature-extraction", EMBEDDING_MODEL, { dtype: "fp32" });

  return async (text) => {
    // The model was trained to use its first token as the meaning of the whole text.
    const output = await extract(text, { pooling: "cls", normalize: true });
    return Array.from(output.data as Float32Array);
  };
}
