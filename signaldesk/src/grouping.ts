import type { Db } from "mongodb";
import { incidents, isDuplicateKey } from "./database.js";
import { fingerprintErrorLog } from "./fingerprint.js";

export interface ErrorLog {
  machine: string;
  text: string;
}

const QUIET_PERIOD_MS = 5 * 60 * 1000;

/** Adds an error log to its open incident, or creates the incident when none is open. */
export async function groupErrorLog(db: Db, log: ErrorLog, now: Date): Promise<void> {
  const fingerprint = fingerprintErrorLog(log.machine, log.text);

  const addToOpenIncident = () =>
    incidents(db).updateOne(
      { fingerprint, isOpen: true },
      {
        $inc: { count: 1 },
        $max: { lastSeenAt: now },
        $setOnInsert: {
          status: "NEW",
          source: log.machine,
          text: log.text,
          firstSeenAt: now,
          tries: 0,
          claimableAt: now,
        },
      },
      { upsert: true },
    );

  // The regular closing may not have reached this incident yet.
  await incidents(db).updateOne(
    { fingerprint, ...openButQuiet(now) },
    { $set: { isOpen: false } },
  );

  try {
    await addToOpenIncident();
  } catch (error) {
    // Another repeat created the incident at the same moment, so now there is one to add to.
    if (!isDuplicateKey(error)) throw error;
    await addToOpenIncident();
  }
}

/** Closes every incident that had 5 quiet minutes, whatever its status. Returns how many. */
export async function closeQuietIncidents(db: Db, now: Date): Promise<number> {
  const result = await incidents(db).updateMany(openButQuiet(now), { $set: { isOpen: false } });
  return result.modifiedCount;
}

function openButQuiet(now: Date) {
  return { isOpen: true, lastSeenAt: { $lte: new Date(now.getTime() - QUIET_PERIOD_MS) } };
}
