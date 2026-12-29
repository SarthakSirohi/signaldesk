import { useCallback, useEffect, useState } from "react";
import { type Client, PAGE_SIZE } from "./client";
import { IncidentDetail } from "./IncidentDetail";
import { IncidentList } from "./IncidentList";
import { Overview } from "./Overview";
import { TicketForm } from "./TicketForm";
import type { Status } from "./types";
import { usePolled } from "./usePolled";

const POLL_MS = 3000;

export function App({ client }: { client: Client }) {
  const [status, setStatus] = useState<Status>();
  const [offset, setOffset] = useState(0);
  const [selected, select] = useSelectedId();
  const [isWriting, setIsWriting] = useState(false);
  // A recording never changes by itself.
  const pollMs = client.recordedAt ? undefined : POLL_MS;

  const page = usePolled(useCallback(() => client.list(status, offset), [client, status, offset]), pollMs);
  const stats = usePolled(useCallback(() => client.stats(), [client]), pollMs);
  const health = usePolled(useCallback(() => client.health(), [client]), pollMs && 15_000);

  const showStatus = (next: Status | undefined) => {
    setStatus(next);
    setOffset(0);
  };
  const refresh = () => {
    page.refresh();
    stats.refresh();
  };

  return (
    <>
      <header className="top">
        <h1>SignalDesk</h1>
        <p className="tagline">Triage for error logs and support tickets</p>
        {client.recordedAt ? (
          <a className="button" href="https://github.com/SarthakSirohi/signaldesk">
            View the code
          </a>
        ) : (
          <>
            <HealthDots health={health} />
            <button type="button" className="button" onClick={() => setIsWriting(true)}>
              Submit a ticket
            </button>
          </>
        )}
      </header>

      {client.recordedAt && (
        <p className="notice">
          <strong>Recorded demo.</strong> These incidents were triaged by a real local run on{" "}
          {new Date(client.recordedAt).toLocaleDateString(undefined, { dateStyle: "long" })}. You can
          review them, but nothing is sent or saved.
        </p>
      )}
      {page.error && (
        <p className="notice notice-error" role="alert">
          {page.error}. Trying again…
        </p>
      )}

      <Overview stats={stats.data} onShowReviews={() => showStatus("NEEDS_REVIEW")} />

      <main className={selected ? "desk has-selection" : "desk"}>
        <IncidentList
          page={page.data}
          counts={stats.data?.byStatus}
          status={status}
          onStatus={showStatus}
          selected={selected}
          onSelect={select}
          offset={offset}
          pageSize={PAGE_SIZE}
          onOffset={setOffset}
        />
        {selected ? (
          <IncidentDetail
            key={selected}
            client={client}
            id={selected}
            pollMs={pollMs}
            onReviewed={refresh}
            onClose={() => select(undefined)}
          />
        ) : (
          <p className="detail empty">Choose an incident to see how it was triaged.</p>
        )}
      </main>

      {isWriting && (
        <TicketForm client={client} onSubmitted={refresh} onClose={() => setIsWriting(false)} />
      )}
    </>
  );
}

function HealthDots({ health }: { health: { data?: { dependencies: Record<string, { status: string; error?: string }> } } }) {
  return (
    <ul className="health" aria-label="Dependencies">
      {Object.entries(health.data?.dependencies ?? {}).map(([name, { status, error }]) => (
        <li key={name} className={status} title={error ?? `${name} is ${status}`}>
          {name}
          <span className="hidden"> is {status}</span>
        </li>
      ))}
    </ul>
  );
}

// Keeps the selected incident in the address, so that it can be linked to and survives a reload.
function useSelectedId() {
  const read = () => window.location.hash.slice(1) || undefined;
  const [id, setId] = useState(read);
  useEffect(() => {
    const update = () => setId(read());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const select = (next: string | undefined) => {
    window.location.hash = next ?? "";
  };
  return [id, select] as const;
}
