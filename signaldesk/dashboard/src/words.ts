import type { Category, Status } from "./types";

export const STATUS_WORDS: Record<Status, string> = {
  NEEDS_REVIEW: "Needs review",
  NEW: "Waiting",
  PROCESSING: "Classifying",
  ACTION_PENDING: "Sending",
  DONE: "Done",
  FAILED: "Failed",
};

export const CATEGORY_WORDS: Record<Category, string> = {
  billing: "Billing",
  auth: "Login & access",
  bug: "Bug",
  outage: "Outage",
  feature_request: "Feature request",
  other: "Other",
};

export function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

export function firstLineOf(text: string): string {
  return text.trim().split("\n")[0] ?? "";
}

export function timeAgo(date: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(date)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
