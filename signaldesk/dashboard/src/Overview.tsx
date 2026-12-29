import type { Stats } from "./types";
import { percent } from "./words";

// The way from raw signals to decisions, in numbers.
export function Overview({ stats, onShowReviews }: { stats?: Stats; onShowReviews: () => void }) {
  if (!stats) return <section className="overview" aria-busy="true" />;

  const { signals, incidents, errorLogs, byStatus } = stats;
  const saved = errorLogs.signals > 0 ? 1 - errorLogs.incidents / errorLogs.signals : 0;
  const waiting = byStatus.NEEDS_REVIEW + byStatus.FAILED;

  return (
    <section className="overview" aria-label="Overview">
      <Step value={signals} label="signals received" note={`${errorLogs.signals} error logs, ${stats.tickets.signals} tickets`} />
      <Step value={incidents} label="incidents to triage" note={`Grouping saved ${percent(saved)} of the error logs' LLM calls`} />
      <Step value={byStatus.DONE} label="done" note={`${byStatus.NEW + byStatus.PROCESSING + byStatus.ACTION_PENDING} in progress`} />
      <button type="button" className="step step-review" onClick={onShowReviews}>
        <span className="step-value">{waiting}</span>
        <span className="step-label">waiting for a person</span>
        <span className="step-note">Too uncertain to act on, or failed</span>
      </button>
    </section>
  );
}

function Step({ value, label, note }: { value: number; label: string; note: string }) {
  return (
    <div className="step">
      <span className="step-value">{value}</span>
      <span className="step-label">{label}</span>
      <span className="step-note">{note}</span>
    </div>
  );
}
