# The incident document is also the job

Incidents need background processing with claims and retries. Instead of adding a separate queue, the worker claims the incident document itself with an atomic MongoDB update and an expiring lock. This keeps one record of the truth and is simpler to explain.

## Consequences

- The lock (5 minutes) must stay longer than the LLM timeout (2 minutes), or a second worker could claim an incident that is still being processed.
- A try is counted when the incident is claimed, so an incident that repeatedly crashes the worker still runs out of tries.
