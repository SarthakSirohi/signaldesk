import { fileURLToPath } from "node:url";

const inDataFolder = (name: string) =>
  fileURLToPath(new URL(`../../data/${name}`, import.meta.url));

export const DATASET_FILE = inDataFolder("customer-support-tickets.csv");
export const LABELLING_FILE = inDataFolder("labelling.csv");
