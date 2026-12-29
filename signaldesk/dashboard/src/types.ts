// What the API sends. The same as in ../src, but dates arrive as text.
export const CATEGORIES = ["billing", "auth", "bug", "outage", "feature_request", "other"] as const;
export type Category = (typeof CATEGORIES)[number];
export const PRIORITIES = ["P0", "P1", "P2", "P3"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const STATUSES = [
  "NEEDS_REVIEW",
  "NEW",
  "PROCESSING",
  "ACTION_PENDING",
  "DONE",
  "FAILED",
] as const;
export type Status = (typeof STATUSES)[number];

export interface Labels {
  category: Category;
  priority: Priority;
}

export interface Example extends Labels {
  id: string;
  // Left out of the recorded demo, because the dataset has its own licence.
  text?: string;
}

export interface Action {
  type: "slack" | "github_issue";
  sentAt?: string;
  isMock?: boolean;
}

export interface Incident {
  id: string;
  isOpen: boolean;
  status: Status;
  source: string;
  text: string;
  ticket?: { id: string; subject: string; body: string };
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  tries: number;
  classification?: Labels & { llmConfidence: number; reason: string };
  examples?: Example[];
  agreement?: number;
  finalConfidence?: number;
  review?: Labels & { reviewedAt: string; isInKnowledgeBase: boolean };
  actions?: Action[];
  // Only on an incident that needed review.
  reviewNotice?: { sentAt?: string; isMock?: boolean };
  lastError?: string;
}

export interface IncidentPage {
  incidents: Incident[];
  total: number;
}

export interface Stats {
  signals: number;
  incidents: number;
  errorLogs: { signals: number; incidents: number };
  tickets: { signals: number; incidents: number };
  byStatus: Record<Status, number>;
  byCategory: Record<Category | "unclassified", number>;
}

export interface Health {
  status: "ok" | "degraded";
  dependencies: Record<string, { status: "available" | "unavailable"; error?: string }>;
}
