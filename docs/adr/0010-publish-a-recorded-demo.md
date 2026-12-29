# Publish the dashboard with recorded incidents

Trying SignalDesk needs Docker, Ollama and about 8 GB of memory, which is too much to ask of somebody who only wants a look. A public server would need a paid machine for Kafka and two databases, and either a GPU or a paid LLM, which contradicts ADR 0004. It would also need logins, because anyone who reaches the API can review incidents.

We therefore publish the same dashboard as a static website with incidents that a real local run triaged. It costs nothing and can't be abused.

## Consequences

- The page says that it is recorded. Reviews change only the visitor's own copy, and tickets can't be submitted.
- The signals are written by us, and the texts of the examples are left out, so nothing of the dataset is published (ADR 0006).
- After a change to triage, the recording is out of date until `npm run demo:record` runs again.
