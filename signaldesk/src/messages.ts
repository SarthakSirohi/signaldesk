import type { WithId } from "mongodb";
import { type Incident, type Labels, labelsOf } from "./database.js";
import type { ActionType } from "./rules.js";

export type Message =
  | { to: "slack"; text: string }
  | { to: "github"; title: string; body: string };

/** What a message needs from an incident, which must have a classification or a review. */
export type MessageIncident = Pick<
  WithId<Incident>,
  "_id" | "text" | "classification" | "finalConfidence"
> & { review?: Labels };

const MAX_TEXT_LENGTH = 3000;
const MAX_FIRST_LINE_LENGTH = 100;

/** The message that carries out an action. */
export function actionMessage(type: ActionType, incident: MessageIncident): Message {
  if (type === "slack") return slackMessage(headingOf(incident), incident);

  const { _id, text } = incident;
  const { category, priority } = requiredLabelsOf(incident);
  const reason = reasonOf(incident);
  const firstLine = text.trim().split("\n")[0]?.trim() ?? "";
  return {
    to: "github",
    title: `[${headingOf(incident)}] ${shorten(firstLine, MAX_FIRST_LINE_LENGTH)}`,
    body: [
      `SignalDesk incident \`${_id}\``,
      `Category: ${category}, priority: ${priority}, ${certaintyOf(incident)}`,
      codeBlock(text),
      ...(reason ? ["The LLM's reason:", codeBlock(reason)] : []),
    ].join("\n\n"),
  };
}

/** Tells reviewers that an uncertain incident is waiting for them. */
export function reviewNoticeMessage(incident: MessageIncident) {
  return slackMessage(`An incident needs review. Suggestion: ${headingOf(incident)}`, incident);
}

function slackMessage(heading: string, incident: MessageIncident) {
  const lines = [
    heading,
    `Incident: ${incident._id}, ${certaintyOf(incident)}`,
    "",
    // Quotes everything after it, so that the text can't pose as one of the lines above.
    `>>> ${escapeForSlack(shorten(incident.text))}`,
  ];
  return { to: "slack", text: lines.join("\n") } as const;
}

function headingOf(incident: MessageIncident): string {
  const { category, priority } = requiredLabelsOf(incident);
  return `${priority} ${category}`;
}

function requiredLabelsOf(incident: MessageIncident) {
  const labels = labelsOf(incident);
  if (!labels) throw new Error("The incident has no classification or review to send");
  return labels;
}

function certaintyOf({ review, finalConfidence }: MessageIncident): string {
  return review ? "reviewed by a person" : `final confidence: ${finalConfidence}`;
}

/** The LLM's reason, unless a review corrected the classification that it explains. */
function reasonOf({ review, classification }: MessageIncident): string | undefined {
  const isCorrected =
    review &&
    (review.category !== classification?.category || review.priority !== classification.priority);
  return isCorrected ? undefined : classification?.reason;
}

/** Otherwise text such as <!channel> from a customer would notify everyone. */
function escapeForSlack(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** Otherwise text from a customer could mention people, link to other issues or add formatting. */
function codeBlock(text: string): string {
  const shortened = shorten(text);
  const longestRun = Math.max(2, ...(shortened.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longestRun + 1);
  return `${fence}text\n${shortened}\n${fence}`;
}

function shorten(text: string, maxLength = MAX_TEXT_LENGTH): string {
  if (text.length <= maxLength) return text;
  // An emoji takes two characters. Half of one is not valid text, so it is left out.
  const start = text.slice(0, maxLength).replace(/[\uD800-\uDBFF]$/, "");
  return `${start}… (shortened)`;
}
