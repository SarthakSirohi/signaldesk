import { type IncidentPage, type Status, STATUSES } from "./types";
import { CATEGORY_WORDS, firstLineOf, STATUS_WORDS, timeAgo } from "./words";

interface Props {
  page?: IncidentPage;
  counts?: Record<Status, number>;
  status?: Status;
  onStatus: (status: Status | undefined) => void;
  selected?: string;
  onSelect: (id: string) => void;
  offset: number;
  pageSize: number;
  onOffset: (offset: number) => void;
}

export function IncidentList(props: Props) {
  const { page, counts, status, onStatus, selected, onSelect, offset, pageSize, onOffset } = props;
  const total = page?.total ?? 0;

  return (
    <section className="list" aria-label="Incidents">
      <div className="filters" role="group" aria-label="Filter by status">
        <button type="button" aria-pressed={!status} onClick={() => onStatus(undefined)}>
          All
        </button>
        {STATUSES.map((name) => (
          <button key={name} type="button" aria-pressed={status === name} onClick={() => onStatus(name)}>
            {STATUS_WORDS[name]} <span className="count">{counts?.[name] ?? ""}</span>
          </button>
        ))}
      </div>

      {page && total === 0 && (
        <p className="empty">
          {status ? `No incident is "${STATUS_WORDS[status]}".` : "No incidents yet. Submit a ticket to create one."}
        </p>
      )}
      <ul>
        {page?.incidents.map((incident) => {
          const labels = incident.review ?? incident.classification;
          return (
            <li key={incident.id}>
              <button
                type="button"
                className="row"
                aria-current={incident.id === selected}
                onClick={() => onSelect(incident.id)}
              >
                <span className={`priority ${labels?.priority ?? "none"}`}>{labels?.priority ?? "–"}</span>
                <span className="row-text">{firstLineOf(incident.text)}</span>
                <span className="row-meta">
                  <span className={`status ${incident.status}`}>{STATUS_WORDS[incident.status]}</span>
                  {labels && <span>{CATEGORY_WORDS[labels.category]}</span>}
                  <span>{incident.source}</span>
                  <span>{timeAgo(incident.lastSeenAt)}</span>
                </span>
                {incident.count > 1 && (
                  <span className="repeats" title={`${incident.count} repeats of this error`}>
                    ×{incident.count}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {total > pageSize && (
        <nav className="pages" aria-label="Pages">
          <button type="button" disabled={offset === 0} onClick={() => onOffset(offset - pageSize)}>
            Newer
          </button>
          <span>
            {offset + 1}–{Math.min(offset + pageSize, total)} of {total}
          </span>
          <button type="button" disabled={offset + pageSize >= total} onClick={() => onOffset(offset + pageSize)}>
            Older
          </button>
        </nav>
      )}
    </section>
  );
}
