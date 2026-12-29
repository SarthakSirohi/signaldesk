# Evaluation data

The dataset and the embedding model stay on your computer and are not committed. The files in
`results/` are: they hold ticket IDs and answers, but no ticket texts.

| Command (run in `signaldesk/`) | What it does |
|---|---|
| `npm run dataset:download` | Downloads the ticket dataset |
| `npm run dataset:counts` | Shows how many tickets fall in each category and priority, and which are evaluated |
| `npm run knowledge:load` | Fills the knowledge base with up to 120 tickets per category, and checks that no evaluation item or near copy is in it. Needs the containers to be running |
| `npm run evaluate` | Compares the four methods on the 70 test items and saves each result in `results/`. Needs the containers and a filled knowledge base. Run it again to continue an interrupted run |
| `npm run evaluate -- --limit 5` | Uses only the first 5 test items, as a quick check |
| `npm run threshold` | Chooses the final confidence below which incidents need review with 172 calibration items, then shows what it does to 172 holdout items (ADR 0009). Needs the same as `evaluate`, and can also be continued |
| `npm run labels` | Shows how far a ticket's text decides its category and priority, without the LLM. Needs a filled knowledge base |
| `npm run crash-test` | Compares 1 worker with 3, then kills 2 of them while they work and checks every ticket. Uses its own containers and a stand-in for the LLM |
| `npm run demo:record` | Triages the signals of the recorded demo and saves them for the dashboard. Needs Ollama and a filled knowledge base |
| `npm run savings` | Replays a fixed hour of generated error logs, and saves how many LLM calls grouping avoids. Needs the containers |

`results/threshold-hybrid-rag.jsonl` holds the 35 tuning items, which chose the first threshold.

The comparison uses 105 of these tickets, scored against the dataset's own labels (ADR 0008).
The same dataset always gives the same 105.

## Credit

The tickets come from [Customer Support Tickets](https://huggingface.co/datasets/Tobi-Bueck/customer-support-tickets)
by Tobi-Bueck (Softoft), licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
We use the English tickets, non-commercially, with written-out line breaks turned into real ones.
