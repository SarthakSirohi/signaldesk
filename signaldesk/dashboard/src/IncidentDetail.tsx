import { useCallback } from "react";
import type { Client } from "./client";
import { Decision } from "./Decision";
import { ReviewForm } from "./ReviewForm";
import type { Action, Incident } from "./types";
import { usePolled } from "./usePolled";
import { CATEGORY_WORDS, STATUS_WORDS } from "./words";

interface Props {
  client: Client;
  id: string;
  pollMs?: number;
  onReviewed: () => void;
  onClose: () => void;
}

export function IncidentDetail({ client, id, pollMs, onReviewed, onClose }: Props) {
  const { data: incident, error, refresh } = usePolled(useCallback(() => client.get(id), [client, id]), pollMs);

  if (!incident) {
    return (
      <p className="detail empty" role={error ? "alert" : undefined}>
        {error ?? "Loading…"}
      </p>
    );
  }
  const labels = incident.review ?? incident.classification;

  return (
    <article className="detail">
      <button type="button" className="back" onClick={onClose}>
        ← All incidents
      </button>
      <header>
        <span className={`status ${incident.status}`}>{STATUS_WORDS[incident.status]}</span>
        <h2>
          {labels ? `${labels.priority} · ${CATEGORY_WORDS[labels.category]}` : "Not classified yet"}
        </h2>
        <p className="facts">{factsOf(incident)}</p>
      </header>

      <pre className="signal">{incident.text}</pre>

      {(incident.status === "NEEDS_REVIEW" || incident.status === "FAILED") && (
        <ReviewForm
          client={client}
          incident={incident}
          onReviewed={() => {
            refresh();
            onReviewed();
          }}
        />
      )}
      {incident.review && (
        <p className="reviewed">
          A person decided: {incident.review.priority} · {CATEGORY_WORDS[incident.review.category]}.{" "}
          {incident.review.isInKnowledgeBase
            ? "Similar incidents now learn from this."
            : "It will be added to the examples."}
        </p>
      )}
      {incident.lastError && <p className="last-error">Last problem: {incident.lastError}</p>}

      <Decision incident={incident} />
      {incident.actions && <Actions actions={incident.actions} />}
    </article>
  );
}

function factsOf({ ticket, source, count, firstSeenAt, isOpen }: Incident): string {
  const since = new Date(firstSeenAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  if (ticket) return `Support ticket, received ${since}`;
  const repeats = count === 1 ? "seen once" : `seen ${count} times`;
  return `Error log from ${source}, ${repeats} since ${since}${isOpen ? ", still open for repeats" : ""}`;
}

const ACTION_WORDS = { slack: "Slack message", github_issue: "GitHub Issue" };

function Actions({ actions }: { actions: Action[] }) {
  return (
    <section>
      <h3>Actions</h3>
      {actions.length === 0 && <p>The rules call for no action.</p>}
      <ul className="actions">
        {actions.map(({ type, sentAt, isMock }) => (
          <li key={type}>
            {ACTION_WORDS[type]}: {!sentAt ? "waiting to be sent" : isMock ? "recorded, not sent (mock mode)" : "sent"}
          </li>
        ))}
      </ul>
    </section>
  );
}
