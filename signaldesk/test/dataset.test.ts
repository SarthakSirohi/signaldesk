import { describe, expect, it } from "vitest";
import { readTickets } from "../src/evaluation/dataset.js";

const HEADER =
  "subject,body,answer,type,queue,priority,language,version,tag_1,tag_2,tag_3,tag_4,tag_5,tag_6,tag_7,tag_8";

interface Row {
  subject?: string;
  body?: string;
  type?: string;
  queue?: string;
  priority?: string;
  language?: string;
  tags?: string[];
}

function csv(...rows: Row[]): string {
  const lines = rows.map((row) => {
    const { subject = "Help", body = "Please", type = "Request", queue = "IT Support" } = row;
    const { priority = "low", language = "en", tags = [] } = row;
    const allTags = Array.from({ length: 8 }, (_, index) => tags[index] ?? "");
    return [subject, body, "An answer", type, queue, priority, language, "51", ...allTags].join(",");
  });
  return [HEADER, ...lines].join("\n");
}
const categoryOf = (row: Row) => readTickets(csv(row))[0]?.category;

describe("readTickets", () => {
  it.each([
    ["auth", { tags: ["Security", "Login"] }],
    ["outage", { queue: "Service Outages and Maintenance", type: "Incident" }],
    ["billing", { queue: "Billing and Payments", tags: ["Refund"] }],
    ["bug", { type: "Problem", tags: ["Crash"] }],
    ["feature_request", { type: "Change", tags: ["Feature"] }],
    ["other", { queue: "Human Resources", type: "Request" }],
  ])("maps to %s", (category, row) => {
    expect(categoryOf(row)).toBe(category);
  });

  it.each([
    ["a billing-queue ticket about something else", { queue: "Billing and Payments", tags: ["Security"] }],
    ["planned maintenance", { queue: "Service Outages and Maintenance", type: "Change" }],
    ["a bug that is also an outage", { type: "Incident", tags: ["Bug", "Outage"] }],
    ["a question about a feature", { type: "Request", tags: ["Feature"] }],
  ])("leaves %s without a category", (_kind, row) => {
    expect(categoryOf(row)).toBeUndefined();
  });

  it.each([
    ["auth", { queue: "Service Outages and Maintenance", type: "Incident", tags: ["Login"] }],
    ["outage", { queue: "Service Outages and Maintenance", type: "Incident", tags: ["Bug"] }],
    ["billing", { queue: "Billing and Payments", type: "Incident", tags: ["Bug", "Refund"] }],
    ["billing", { queue: "Billing and Payments", type: "Change", tags: ["Feature", "Invoice"] }],
  ])("uses the first match, %s, when several labels fit", (category, row) => {
    expect(categoryOf(row)).toBe(category);
  });

  it.each([
    ["high", "P1"],
    ["medium", "P2"],
    ["low", "P3"],
  ])("maps %s priority to %s", (priority, expected) => {
    expect(readTickets(csv({ priority }))[0]?.priority).toBe(expected);
  });

  it("skips other languages and tickets without a subject, keeping each ticket's row as its ID", () => {
    const tickets = readTickets(
      csv({ language: "de" }, { subject: " " }, { subject: "Kept" }, { subject: "Also kept" }),
    );

    expect(tickets.map(({ id, subject }) => `${id} ${subject}`)).toEqual([
      "ticket-3 Kept",
      "ticket-4 Also kept",
    ]);
  });

  it("turns the dataset's written-out line breaks into real ones", () => {
    expect(readTickets(csv({ body: "Hello\\n\\nIt broke<br>Thanks" }))[0]?.body).toBe(
      "Hello\n\nIt broke\nThanks",
    );
  });
});
