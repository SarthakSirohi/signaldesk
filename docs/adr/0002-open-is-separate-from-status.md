# Whether an incident is open is separate from its status

An incident can finish triage while its error is still repeating, or go quiet while still waiting for a human. We therefore track grouping in `isOpen` and triage progress in `status`, rather than adding a CLOSED status. A unique partial index on open incidents allows only one per fingerprint.

## Consequences

- A repeat of a DONE incident that is still open only raises its count and makes no new LLM call.
- An incident can be closed and still be NEEDS_REVIEW.
- The same fingerprint creates a new incident after 10 quiet minutes.
