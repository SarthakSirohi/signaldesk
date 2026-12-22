import { describe, expect, it } from "vitest";
import { INCIDENT_STATUSES, incidents } from "../src/database.js";
import { closeQuietIncidents, groupErrorLog } from "../src/grouping.js";
import { useTestDatabase } from "./testDatabase.js";

const db = useTestDatabase("grouping");
const allIncidents = () => incidents(db).find().sort({ firstSeenAt: 1 }).toArray();

const start = new Date("2026-12-23T10:00:00Z");
const minutesLater = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
const diskFull = { machine: "web-1", text: "Disk full" };

describe("groupErrorLog", () => {
  it("creates one open incident from repeats, keeping the first text", async () => {
    await groupErrorLog(db, { machine: "web-1", text: "Query took 1500 ms" }, start);
    await groupErrorLog(db, { machine: "web-1", text: "Query took 900 ms" }, start);
    await groupErrorLog(db, { machine: "web-1", text: "Query took 27 ms" }, start);

    expect(await allIncidents()).toMatchObject([
      { isOpen: true, status: "NEW", source: "web-1", text: "Query took 1500 ms", count: 3 },
    ]);
  });

  it("counts every one of many simultaneous repeats in one incident", async () => {
    await Promise.all(
      Array.from({ length: 50 }, (_, index) =>
        groupErrorLog(db, { machine: "web-1", text: `Query took ${index} ms` }, start),
      ),
    );

    expect(await allIncidents()).toMatchObject([{ isOpen: true, count: 50 }]);
  });

  it("creates two incidents for the same error on two machines", async () => {
    await groupErrorLog(db, diskFull, start);
    await groupErrorLog(db, { machine: "web-2", text: "Disk full" }, start);

    const found = await allIncidents();
    expect(found.map(({ source, count }) => `${source}: ${count}`).sort()).toEqual([
      "web-1: 1",
      "web-2: 1",
    ]);
  });

  it("creates a new incident for a repeat after 10 quiet minutes", async () => {
    await groupErrorLog(db, diskFull, start);
    await groupErrorLog(db, diskFull, minutesLater(10));

    expect(await allIncidents()).toMatchObject([
      { isOpen: false, count: 1 },
      { isOpen: true, count: 1 },
    ]);
  });

  it("keeps one incident open while repeats are less than 10 minutes apart", async () => {
    await groupErrorLog(db, diskFull, start);
    await groupErrorLog(db, diskFull, minutesLater(9));
    await groupErrorLog(db, diskFull, minutesLater(18));

    expect(await allIncidents()).toMatchObject([{ isOpen: true, count: 3 }]);
  });

  it("creates one new incident from simultaneous repeats after 10 quiet minutes", async () => {
    await groupErrorLog(db, diskFull, start);
    await Promise.all(
      Array.from({ length: 20 }, () => groupErrorLog(db, diskFull, minutesLater(10))),
    );

    expect(await allIncidents()).toMatchObject([
      { isOpen: false, count: 1 },
      { isOpen: true, count: 20 },
    ]);
  });
});

describe("closeQuietIncidents", () => {
  it.each(INCIDENT_STATUSES)("closes a quiet %s incident and keeps its status", async (status) => {
    await groupErrorLog(db, diskFull, start);
    await incidents(db).updateOne({}, { $set: { status } });

    await closeQuietIncidents(db, minutesLater(10));

    expect(await allIncidents()).toMatchObject([{ isOpen: false, status }]);
  });

  it("leaves an incident open before 10 quiet minutes have passed", async () => {
    await groupErrorLog(db, diskFull, start);

    await closeQuietIncidents(db, minutesLater(9));

    expect(await allIncidents()).toMatchObject([{ isOpen: true }]);
  });
});
