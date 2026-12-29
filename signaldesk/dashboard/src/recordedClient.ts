import { type Client, PAGE_SIZE } from "./client";
import {
  CATEGORIES,
  type Health,
  type Incident,
  type Stats,
  STATUSES,
} from "./types";

export interface Recording {
  recordedAt: string;
  health: Health;
  incidents: Incident[];
}

// Shows incidents that a real SignalDesk processed earlier, so it needs no server. Reviews change
// only this copy, and are gone after reloading the page.
export function createRecordedClient({ recordedAt, health, incidents }: Recording): Client {
  const saved = structuredClone(incidents);
  const find = (id: string) => {
    const incident = saved.find((candidate) => candidate.id === id);
    if (!incident) throw new Error("Incident not found");
    return incident;
  };

  return {
    recordedAt,
    async list(status, offset) {
      const matching = saved.filter((incident) => !status || incident.status === status);
      return { incidents: matching.slice(offset, offset + PAGE_SIZE), total: matching.length };
    },
    async get(id) {
      return structuredClone(find(id));
    },
    async review(id, corrections) {
      const incident = find(id);
      const { category, priority } = { ...incident.classification, ...corrections };
      if (!category || !priority) throw new Error("Give both a category and a priority");

      incident.review = {
        category,
        priority,
        reviewedAt: new Date().toISOString(),
        isInKnowledgeBase: false,
      };
      incident.status = "DONE";
      return structuredClone(incident);
    },
    async submitTicket() {
      throw new Error("The recorded demo has no LLM to classify a new ticket. Run SignalDesk to try it.");
    },
    async stats() {
      return statsOf(saved);
    },
    async health() {
      return health;
    },
  };
}

function statsOf(incidents: Incident[]): Stats {
  const compare = (included: Incident[]) => ({
    signals: included.reduce((sum, { count }) => sum + count, 0),
    incidents: included.length,
  });
  const countEach = <Name extends string>(names: readonly Name[], nameOf: (incident: Incident) => string) =>
    Object.fromEntries(
      names.map((name) => [name, incidents.filter((incident) => nameOf(incident) === name).length]),
    ) as Record<Name, number>;

  return {
    ...compare(incidents),
    errorLogs: compare(incidents.filter(({ ticket }) => !ticket)),
    tickets: compare(incidents.filter(({ ticket }) => ticket)),
    byStatus: countEach(STATUSES, ({ status }) => status),
    byCategory: countEach(
      [...CATEGORIES, "unclassified"],
      ({ review, classification }) => (review ?? classification)?.category ?? "unclassified",
    ),
  };
}
