# Evaluation data

Everything here except this file stays on your computer and is not committed.

| Command (run in `signaldesk/`) | What it does |
|---|---|
| `npm run dataset:download` | Downloads the ticket dataset |
| `npm run dataset:counts` | Shows how many tickets fall in each category and priority, and which are evaluated |

The evaluation uses 105 of these tickets, scored against the dataset's own labels (ADR 0008).
The same dataset always gives the same 105.

## Credit

The tickets come from [Customer Support Tickets](https://huggingface.co/datasets/Tobi-Bueck/customer-support-tickets)
by Tobi-Bueck (Softoft), licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
We use the English tickets, non-commercially, with written-out line breaks turned into real ones.
