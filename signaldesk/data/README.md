# Evaluation data

Everything here except this file stays on your computer and is not committed.

| Command (run in `signaldesk/`) | What it does |
|---|---|
| `npm run dataset:download` | Downloads the ticket dataset |
| `npm run dataset:counts` | Shows how many tickets fall in each category and priority |
| `npm run labelling:prepare` | Writes `labelling.csv`, the 150 items to label by hand |

`labelling.csv` is never overwritten. The same dataset always gives the same 150 items.

## Labelling

Fill in the last two columns of `labelling.csv`:

- `category`: billing, auth, bug, outage, feature_request or other
- `priority`: P0 (most urgent), P1, P2 or P3 (least urgent)

Decide from the text alone. Don't look the item up in the dataset or ask a model.
In Excel, save it as "CSV UTF-8". Keep a copy somewhere safe, because Git does not have one.

## Credit

The tickets come from [Customer Support Tickets](https://huggingface.co/datasets/Tobi-Bueck/customer-support-tickets)
by Tobi-Bueck (Softoft), licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
We use the English tickets, non-commercially, with written-out line breaks turned into real ones.
The error logs are our own.
