import { parse } from "csv-parse/sync";
import { z } from "zod";
import type { Category, Priority } from "../classifier.js";

export interface DatasetTicket {
  /** The ticket's row in the dataset file, such as ticket-123. */
  id: string;
  subject: string;
  body: string;
  /** Mapped from the dataset's own labels. Absent when they don't clearly fit a category. */
  category?: Category;
  /** Mapped from the dataset's own priority. */
  priority: Priority;
}

/** The ticket's text as its incident would have it. */
export function textOf({ subject, body }: DatasetTicket): string {
  return `${subject}\n\n${body}`;
}

const rowSchema = z.object({
  subject: z.string(),
  body: z.string(),
  type: z.string(),
  queue: z.string(),
  priority: z.enum(["high", "medium", "low"]),
  language: z.string(),
  tag_1: z.string(),
  tag_2: z.string(),
  tag_3: z.string(),
  tag_4: z.string(),
  tag_5: z.string(),
  tag_6: z.string(),
  tag_7: z.string(),
  tag_8: z.string(),
});
type Row = z.output<typeof rowSchema>;

const PRIORITY_MAPPING = { high: "P1", medium: "P2", low: "P3" } as const;

/** Reads the dataset's English tickets. Those without a subject are skipped, as our API would. */
export function readTickets(csv: string): DatasetTicket[] {
  const rows = z.array(rowSchema).parse(parse(csv, { columns: true, bom: true }));

  return rows
    .map((row, index) => ({
      id: `ticket-${index + 1}`,
      language: row.language,
      subject: cleanText(row.subject),
      body: cleanText(row.body),
      category: mapCategory(row),
      priority: PRIORITY_MAPPING[row.priority],
    }))
    .filter(({ language, subject, body }) => language === "en" && subject && body)
    .map(({ language: _language, ...ticket }) => ticket);
}

/** The mapping approved by the maintainer in issue #6. The first match wins. */
function mapCategory(row: Row): Category | undefined {
  const { queue, type } = row;
  const tags = [
    row.tag_1, row.tag_2, row.tag_3, row.tag_4, row.tag_5, row.tag_6, row.tag_7, row.tag_8,
  ];
  const hasTag = (...wanted: string[]) => wanted.some((tag) => tags.includes(tag));
  const isBroken = type === "Incident" || type === "Problem";

  if (hasTag("Login")) return "auth";
  if (queue === "Service Outages and Maintenance" && isBroken) return "outage";
  if (queue === "Billing and Payments" && hasTag("Billing", "Payment", "Refund", "Invoice")) {
    return "billing";
  }
  if (isBroken && hasTag("Bug", "Crash") && !hasTag("Outage", "Disruption")) return "bug";
  if (type === "Change" && hasTag("Feature")) return "feature_request";
  if (
    type === "Request" &&
    ["Sales and Pre-Sales", "Human Resources", "General Inquiry"].includes(queue)
  ) {
    return "other";
  }
  return undefined;
}

/** The dataset writes some line breaks as "\n" or "<br>". */
function cleanText(text: string): string {
  return text.replaceAll("\\n", "\n").replace(/<br\s*\/?>/gi, "\n").trim();
}
