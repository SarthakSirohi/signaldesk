import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { readTickets } from "./dataset.js";
import { DATASET_FILE, LABELLING_FILE } from "./files.js";
import { selectItems, toLabellingCsv } from "./labelling.js";

// Writes the 150 items to label by hand.
// Run it with: npm run labelling:prepare
if (existsSync(LABELLING_FILE)) {
  console.log(`Nothing changed, because this file may hold hand labels: ${LABELLING_FILE}`);
} else {
  const items = selectItems(readTickets(await readFile(DATASET_FILE, "utf8")));
  // "wx" refuses to replace a file, even one created since the check above.
  await writeFile(LABELLING_FILE, toLabellingCsv(items), { flag: "wx" });

  const count = (split: string, isTicket: boolean) =>
    items.filter((item) => item.split === split && (item.source === "ticket") === isTicket).length;
  for (const split of ["threshold", "test"]) {
    console.log(`${split}: ${count(split, true)} tickets, ${count(split, false)} error logs`);
  }
  console.log(`Wrote ${items.length} items to ${LABELLING_FILE}`);
}
