import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { DATASET_FILE } from "./files.js";

// Downloads the ticket dataset (CC BY-NC 4.0, credited in data/README.md).
// Run it with: npm run dataset:download

// One fixed version, because the selected items depend on its exact rows.
const URL =
  "https://huggingface.co/datasets/Tobi-Bueck/customer-support-tickets/resolve/" +
  "ddf1c81a5475992c4fa6752bf1e8b4e31f07bbeb/aa_dataset-tickets-multi-lang-5-2-50-version.csv";
const SHA256 = "f187c090e59581c2bbf3aa1377c8db4dd647464ecf2ae51bf8966e42e0ed6bc0";

if (existsSync(DATASET_FILE)) {
  console.log(`Already downloaded: ${DATASET_FILE}`);
} else {
  const response = await fetch(URL);
  if (!response.ok) throw new Error(`Download failed: ${response.status} ${response.statusText}`);

  const content = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(content).digest("hex") !== SHA256) {
    throw new Error("The downloaded file is not the expected version, so it was not saved");
  }
  await writeFile(DATASET_FILE, content);
  console.log(`Downloaded ${(content.length / 1e6).toFixed(0)} MB to ${DATASET_FILE}`);
}
