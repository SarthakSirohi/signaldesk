import type { WithId } from "mongodb";
import type { Incident } from "./database.js";
import type { ActionType } from "./rules.js";

export type Message =
  | { to: "slack"; text: string }
  | { to: "github"; title: string; body: string };

/** What a message needs from an incident. Only a classified incident has a message. */
export type ClassifiedIncident = Pick<WithId<Incident>, "_id" | "text"> &
  Required<Pick<Incident, "classification" | "finalConfidence">>;

const MAX_TEXT_LENGTH = 3000;
const MAX_FIRST_LINE_LENGTH = 100;

/** The message that carries out an action. */
export function actionMessage(type: ActionType, incident: ClassifiedIncident): Message {
  if (type === "slack") return slackMessage(headingOf(incident), incident);

  const { _id, text, classification, finalConfidence } = incident;
  const firstLine = text.trim().split("\n")[0]?.trim() ?? "";
  return {
    to: "github",
    title: `[${headingOf(incident)}] ${shorten(firstLine, MAX_FIRST_LINE_LENGTH)}`,
    body: [
      `SignalDesk incident \`${_id}\``,
      `Category: ${classification.category}, priority: ${classification.priority}, final confidence: ${finalConfidence}`,
      codeBlock(text),
      "The LLM's reason:",
      codeBlock(classification.reason),
    ].join("\n\n"),
  };
}

/** Tells reviewers that an uncertain incident is waiting for them. */
export function reviewNoticeMessage(incident: ClassifiedIncident) {
  return slackMessage(`An incident needs review. Suggestion: ${headingOf(incident)}`, incident);
}

function slackMessage(heading: string, { _id, text, finalConfidence }: ClassifiedIncident) {
  const lines = [
    heading,
    `Incident: ${_id}, final confidence: ${finalConfidence}`,
    "",
    // Quotes everything after it, so that the text can't pose as one of the lines above.
    `>>> ${escapeForSlack(shorten(text))}`,
  ];
  return { to: "slack", text: lines.join("\n") } as const;
}

function headingOf({ classification }: ClassifiedIncident): string {
  return `${classification.priority} ${classification.category}`;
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
