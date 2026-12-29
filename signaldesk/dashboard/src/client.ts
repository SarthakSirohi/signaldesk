import type { Health, Incident, IncidentPage, Labels, Stats, Status } from "./types";

export const PAGE_SIZE = 25;

// Everything that the dashboard needs from SignalDesk.
export interface Client {
  // When the data was recorded. Absent when it comes from a running SignalDesk.
  recordedAt?: string;
  list(status: Status | undefined, offset: number): Promise<IncidentPage>;
  get(id: string): Promise<Incident>;
  review(id: string, corrections: Partial<Labels>): Promise<Incident>;
  submitTicket(ticket: { subject: string; body: string }): Promise<void>;
  stats(): Promise<Stats>;
  health(): Promise<Health>;
}

// Talks to the API that also serves this page.
export const liveClient: Client = {
  list: (status, offset) => {
    const query = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (status) query.set("status", status);
    return call(`/incidents?${query}`);
  },
  get: (id) => call(`/incidents/${id}`),
  review: (id, corrections) => call(`/incidents/${id}/review`, corrections),
  submitTicket: (ticket) => call("/tickets", ticket),
  stats: () => call("/stats"),
  health: () => call("/health"),
};

async function call<Result>(path: string, body?: object): Promise<Result> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: body && { "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach the SignalDesk API");
  }
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer.error ?? `The API answered ${response.status}`);
  return answer;
}
