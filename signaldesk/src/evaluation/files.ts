import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export const DATASET_FILE = fileURLToPath(
  new URL("../../data/customer-support-tickets.csv", import.meta.url),
);

/** Where the evaluation scripts keep the embedding model between runs. */
export const MODEL_FOLDER = fileURLToPath(new URL("../../data/models", import.meta.url));
export const RESULTS_FOLDER = fileURLToPath(new URL("../../data/results", import.meta.url));

/** SignalDesk's database, as seen from outside its containers. */
export const MONGODB_URI =
  process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27018/signaldesk?directConnection=true";

const DATASET_SHA256 = "f187c090e59581c2bbf3aa1377c8db4dd647464ecf2ae51bf8966e42e0ed6bc0";

/** Reads the downloaded dataset, or throws when it is missing or has been changed. */
export async function readDataset(): Promise<string> {
  const content = await readFile(DATASET_FILE).catch(() => {
    throw new Error("The dataset is missing; run: npm run dataset:download");
  });
  checkDataset(content);
  return content.toString("utf8");
}

/** Throws unless this is the exact version that the selected items depend on. */
export function checkDataset(content: Buffer): void {
  if (createHash("sha256").update(content).digest("hex") !== DATASET_SHA256) {
    throw new Error("The dataset is not the expected version; delete it and download it again");
  }
}
