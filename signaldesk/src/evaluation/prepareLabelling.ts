import { readTickets } from "./dataset.js";
import { createFile, LABELLING_FILE, readDataset } from "./files.js";
import { type LabellingItem, selectItems, toLabellingCsv } from "./labelling.js";

// Writes the 150 items to label by hand.
// Run it with: npm run labelling:prepare
const items = selectItems(readTickets(await readDataset()));

if (await createFile(LABELLING_FILE, toLabellingCsv(items))) {
  showCounts("threshold");
  showCounts("test");
  console.log(`Wrote ${items.length} items to ${LABELLING_FILE}`);
} else {
  console.log(`Nothing changed, because this file may hold hand labels: ${LABELLING_FILE}`);
}

function showCounts(split: LabellingItem["split"]): void {
  const inSplit = items.filter((item) => item.split === split);
  const tickets = inSplit.filter((item) => item.source === "ticket").length;
  console.log(`${split}: ${tickets} tickets, ${inSplit.length - tickets} error logs`);
}
