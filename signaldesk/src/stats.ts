import type { Db } from "mongodb";
import { CATEGORIES, type Category } from "./classifier.js";
import { type Incident, INCIDENT_STATUSES, incidents } from "./database.js";

interface Comparison {
  signals: number;
  incidents: number;
}

/** Counts of incidents, except for the signals. */
export interface Stats extends Comparison {
  errorLogs: Comparison;
  /** Never grouped, so there are always as many incidents as signals. */
  tickets: Comparison;
  byStatus: Record<Incident["status"], number>;
  /** By the review's category, or else the classification's. */
  byCategory: Record<Category | "unclassified", number>;
}

interface Group extends Comparison {
  _id: { isTicket: boolean; status: Incident["status"]; category: Category | "unclassified" };
}

/** Summarises every incident, whether it is open or closed. */
export async function getStats(db: Db): Promise<Stats> {
  const groups = await incidents(db)
    .aggregate<Group>([
      {
        $group: {
          _id: {
            isTicket: { $eq: [{ $type: "$ticket" }, "object"] },
            status: "$status",
            // The same choice as labelsOf makes.
            category: { $ifNull: ["$review.category", "$classification.category", "unclassified"] },
          },
          signals: { $sum: "$count" },
          incidents: { $sum: 1 },
        },
      },
    ])
    .toArray();

  const compare = (isIncluded: (group: Group) => boolean): Comparison => {
    const included = groups.filter(isIncluded);
    return {
      signals: included.reduce((sum, { signals }) => sum + signals, 0),
      incidents: included.reduce((sum, group) => sum + group.incidents, 0),
    };
  };
  const countEach = <Name extends string>(names: readonly Name[], nameOf: (group: Group) => string) =>
    Object.fromEntries(
      names.map((name) => [name, compare((group) => nameOf(group) === name).incidents]),
    ) as Record<Name, number>;

  return {
    ...compare(() => true),
    errorLogs: compare(({ _id }) => !_id.isTicket),
    tickets: compare(({ _id }) => _id.isTicket),
    byStatus: countEach(INCIDENT_STATUSES, ({ _id }) => _id.status),
    byCategory: countEach([...CATEGORIES, "unclassified"], ({ _id }) => _id.category),
  };
}
