import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export const DATASET_FILE = fileURLToPath(
  new URL("../../data/customer-support-tickets.csv", import.meta.url),
);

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
