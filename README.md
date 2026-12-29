# SignalDesk

[![Tests](https://github.com/SarthakSirohi/signaldesk/actions/workflows/test.yml/badge.svg)](https://github.com/SarthakSirohi/signaldesk/actions/workflows/test.yml)

SignalDesk turns error logs and support tickets into incidents, and triages each one with an LLM that runs on your own computer. It acts on the results it is sure about, in Slack or as a GitHub Issue, and asks a person about the rest. Each review becomes an example for later incidents.

**[Try the recorded demo](https://sarthaksirohi.github.io/signaldesk/)**: the real dashboard with incidents from a local run, without installing anything.

[![The dashboard, with an incident that waits for a person](docs/images/dashboard.png)](https://sarthaksirohi.github.io/signaldesk/)

It is built on top of my [distributed logging pipeline](https://github.com/SarthakSirohi/Distributed-Log-Ingestion-Pipeline), which is included here and [described below](#the-logging-pipeline). Everything runs locally and free of charge.

**In short:**

- **Similar past examples helped the LLM.** Its category matched the dataset's label on 90.0% of 70 test tickets, against 77.1% without examples.
- **Grouping repeated errors saved 47.4% of the LLM calls** on a generated hour of error logs.
- **It knows when to ask.** On 172 other tickets, it sent 23% to a person, and those included 9 of the 10 that the LLM got wrong.
- **Killing workers lost nothing.** With 90 tickets sent, we killed 2 of 3 workers. Every ticket still ended as exactly one finished incident.
- **One part is still weak:** the priority matched only 47.1% of the time, mostly because the dataset's priorities hardly follow from the text.

The [results](#results) say what these numbers do and don't show.

## How it works

```mermaid
flowchart TD
    services[Services] -->|error logs| logs([Kafka topic: logs])
    user[Support user] -->|POST /tickets| api[API]
    api --> tickets([Kafka topic: tickets])

    logs --> intake[Group repeated errors<br/>One incident per ticket]
    tickets --> intake
    intake --> incidents[(Incidents<br/>MongoDB)]

    incidents --> search[Find 5 similar examples<br/>vector + keyword search]
    kb[(Knowledge base<br/>MongoDB)] --> search
    search --> llm[Classify with the LLM<br/>Ollama]
    llm --> sure{Final confidence<br/>at or above the threshold?}

    sure -->|yes| rules[Rules choose the actions]
    sure -->|no| review[A person approves or corrects]
    review --> rules
    review -->|review entry| kb
    rules --> slack[Slack message]
    rules --> github[GitHub Issue]
```

1. **Group.** Repeats of an error on one machine become one incident, even when IDs, numbers, IPs or timestamps differ. After 5 quiet minutes, the same error starts a new incident. Every ticket gets its own.
2. **Find examples.** Vector search finds similar meanings and keyword search finds exact terms. Reciprocal Rank Fusion merges both rankings into 5 labelled examples. Showing the LLM such examples is called retrieval-augmented generation (RAG).
3. **Classify.** The LLM gives a category, a priority and a reason. Its reply must match a fixed schema, or the incident is tried again.
4. **Decide.** The final confidence is the average of the LLM's own rating and the share of examples that have the same category. Below the threshold, a person must review the incident, and a Slack message tells the reviewers.
5. **Act.** A [short table of rules](signaldesk/src/rules.ts) chooses a Slack message, a GitHub Issue, both or neither. By default, SignalDesk runs in mock mode: messages are only recorded, not sent.

The [glossary](GLOSSARY.md) defines the terms used here and in the code.

## Setup

You need:

- [Docker](https://docs.docker.com/get-docker/) with Compose, and about 8 GB of memory for it
- [Node.js](https://nodejs.org) 22.12 or later, for the scripts that prepare the examples. They don't run on Macs with an Intel processor, because the embedding library no longer supports those
- [Ollama](https://ollama.com/download), running on your computer and not in Docker
- free ports 3001, 3002, 8000, 8010 and 27018

An NVIDIA GPU with 4 GB makes the LLM much faster. The commands are for bash; on Windows, use Git Bash.

**1. Download the LLM** (2.5 GB)

```bash
ollama pull qwen3:4b-instruct
```

**2. Start everything**

```bash
git clone https://github.com/SarthakSirohi/signaldesk.git
cd signaldesk
docker compose up -d --build
```

**3. Fill the knowledge base.** Without examples, every incident would need review.

```bash
cd signaldesk
npm ci
npm run dataset:download
npm run knowledge:load
```

**4. Check that everything is available**

```bash
curl http://localhost:8010/health
```

If Ollama is unavailable on Linux, let containers reach it by starting it with `OLLAMA_HOST=0.0.0.0`. This also opens it to your network, so use a firewall.

## Try it

Open the dashboard at http://localhost:8010 to submit tickets, follow incidents and review the uncertain ones. The same works from the command line.

Submit a ticket, then look at its incident. The first one may have to wait until the worker has downloaded its embedding model.

```bash
curl http://localhost:8010/tickets -H "Content-Type: application/json" \
  -d '{"subject": "Charged twice", "body": "I was charged twice this month. Please refund one payment."}'

curl http://localhost:8010/incidents
```

Publish 67 error logs in bursts, which become 5 incidents:

```bash
docker compose run --rm signaldesk-api node dist/publishErrors.js
curl http://localhost:8010/stats
```

Send something unclear, find it among the incidents that need review, and correct it:

```bash
curl http://localhost:8010/tickets -H "Content-Type: application/json" \
  -d '{"subject": "Hello", "body": "A question about your opening hours and the invoice for the login problem in the new feature."}'

curl "http://localhost:8010/incidents?status=NEEDS_REVIEW"

curl http://localhost:8010/incidents/<id>/review -H "Content-Type: application/json" \
  -d '{"category": "billing", "priority": "P1"}'
```

See what the worker does with `docker compose logs -f signaldesk-worker`.

### API

| Endpoint | What it does |
|---|---|
| `POST /tickets` | Submits a ticket with a `subject` and a `body`. Answers 202 with its ID |
| `GET /incidents` | Lists incidents, newest first, such as `?status=NEEDS_REVIEW&limit=20&offset=40`. Shows 50 by default and at most 100, with the `total` |
| `GET /incidents/:id` | Shows one incident with its classification, examples, actions and errors |
| `POST /incidents/:id/review` | Approves with `{}`, or corrects the `category`, the `priority` or both. Answers 409 unless the incident is NEEDS_REVIEW or FAILED. One that was never classified needs both |
| `GET /stats` | Counts incidents by status and category, and compares signals (error logs and tickets) with incidents |
| `GET /health` | Shows whether MongoDB, Kafka and Ollama can be reached |

### Settings

Copy `.env.example` to `.env` to change the LLM or the threshold, or to really send messages to Slack and GitHub. The file explains each setting. Then run `docker compose up -d` again. Another LLM must first be downloaded with `ollama pull`.

## Results

All results in this section come from saved runs on one computer:

- **LLM:** `qwen3:4b-instruct` in Ollama, with `bge-small-en-v1.5` for embeddings
- **Hardware:** AMD Ryzen 5 4600H, 15 GiB RAM, NVIDIA GeForce GTX 1650 with 4 GB

The [saved results](signaldesk/data/results) hold every single answer, and you can [repeat the measurements](#repeating-the-measurements).

### Four ways to classify

Each method classified the same 70 test tickets with the same LLM. The knowledge base held 645 other tickets, and none of them nearly matched a test ticket.

| Method | Accuracy | Macro-F1 | Priority accuracy | Recall@5 | Average latency |
|---|---|---|---|---|---|
| LLM only | 77.1% | 75.7% | 34.3% | n/a | 3.8 s |
| Vector RAG | 90.0% | 89.5% | 40.0% | 81.7% | 5.9 s |
| Keyword RAG | 88.6% | 88.3% | 41.4% | 75.1% | 5.9 s |
| **Hybrid RAG** (used) | 90.0% | 90.0% | 47.1% | 81.7% | 5.8 s |

Accuracy is the share of tickets whose category matched the dataset's label. Macro-F1 also measures the category, but counts every category equally. Recall@5 is the share of the 5 examples that have the ticket's category.

- **Examples helped.** Hybrid RAG got 10 tickets right that the LLM alone got wrong, and 1 the other way round. They cost about 2 seconds per ticket.
- **Hybrid RAG is not proven to be the best.** The three RAG methods are only one ticket apart on the category, and 70 tickets can't separate them.
- **Priority is weak, and mostly because of the labels.** Hybrid RAG matched 33 of 70. Always answering P2 would match 28, and the LLM alone did worse than that. The dataset's priorities hardly follow from the text: among the 645 examples, the 5 most similar tickets predict the category of a ticket 90.1% of the time, but its priority only 43.4%, when always answering P2 gives 38.0%.
- **The LLM can't tell when it is wrong.** Without examples, it rated itself at least 0.95 sure on all 70 tickets, including the 16 that it got wrong. That is why the final confidence also uses the examples.
- **"Right" and "wrong" mean the dataset's own label**, and some of those labels are wrong.

### When to ask a person

An incident is only acted on without a review when its final confidence reaches the threshold. The threshold of 0.89 was chosen on 172 calibration tickets, by a rule set beforehand: the lowest one at which at least 95% of the accepted tickets have the right category. In effect, at least 4 of the 5 examples must agree with the LLM. Then it was measured once, on 172 holdout tickets that played no part in the choice:

| On the 172 holdout tickets | First threshold (0.59) | Now (0.89) |
|---|---|---|
| Wrong categories caught | 1 of 10 | **9 of 10** |
| Right category among the accepted | 94.7% | **99.2%** (likely range 95.9% to 99.9%) |
| Sent to a person | 1.2% | 22.7% |

- **It costs reviews.** Of the 39 holdout tickets that it sent to a person, the LLM had 30 right.
- **On the 70 test tickets**, it caught all 7 wrong categories and sent 19 to a person.
- **On the calibration tickets**, it caught 17 of 22. There were more wrong answers in that half, so expect results between the two.
- **The first threshold failed for a reason.** It asked for 85% right, but the LLM is right about 90% of the time, so accepting everything already met it. [The decision record](docs/adr/0009-calibrate-the-review-check.md) also lists what else was tried.

You can set another one with `THRESHOLD` in `.env`. A higher one catches more mistakes and needs more reviews.

### What grouping saves

The LLM is called once per incident, unless a call fails, so repeats of an error cost nothing. We replayed one hour of generated error logs through the real grouping and processing code, with a simulated clock. A stand-in for the LLM counted the calls, so this result does not depend on the LLM or the hardware:

| | |
|---|---|
| Error logs, so LLM calls without grouping | 175 |
| Different errors | 45 |
| Incidents, so LLM calls with grouping | 92 |
| **LLM calls saved** | **47.4%** |

**This depends on how repetitive the errors are.** We assumed that a few errors cause most of the logs: the most common one appears 40 times, the next 20 times, and so on, spread over the hour. Bursts save more: the 67 errors in [Try it](#try-it) become 5 incidents. If no error repeated, grouping would save nothing.

The savings come from error logs. Every ticket gets its own incident, so grouping saves nothing on tickets.

### What happens when workers are killed

We ran the real API, Kafka, databases and workers in containers, with a stand-in for the LLM that always takes 1 second:

| | |
|---|---|
| 1 worker | 0.92 tickets a second, and 0.95 when measured again at the end |
| 3 workers | 2.65 tickets a second |
| Tickets sent before 2 of the 3 workers were killed | 90 |
| **Lost, or turned into two incidents** | **0** |
| Finished in the end | 90, after 5 minutes |

The killed workers had each locked an incident. The last worker could only take those two over when their locks ran out after 5 minutes, which is why it took that long. Trying again cost 2 extra LLM calls. This was one run on one computer. With the real LLM, more workers only help if the computer can run more LLM calls at once.

### Repeating the measurements

Run these in the inner `signaldesk/` folder, after [loading the knowledge base](#setup). Results are saved in its `data/results` folder.

```bash
npm run evaluate   # the four methods, about half an hour
npm run threshold  # the threshold, about 40 minutes
npm run labels     # how far the text decides the labels, a few seconds
npm run savings    # what grouping saves, a few seconds
npm run crash-test # speed and killed workers, about 8 minutes, in its own containers
npm test           # the tests; they need the containers, but not Ollama
```

## Design decisions

| Decision | Why |
|---|---|
| [The incident is also the job](docs/adr/0001-incident-document-is-the-job.md) | One atomic database update claims an incident, so no separate queue is needed |
| [Open is separate from status](docs/adr/0002-open-is-separate-from-status.md) | An error can still repeat after its triage is done, or go quiet while it waits for a person |
| [A second MongoDB](docs/adr/0003-separate-atlas-local-database.md) | The pipeline's MongoDB has no vector search, and the pipeline had to stay unchanged |
| [Free local models only](docs/adr/0004-free-local-models-only.md) | No budget for paid APIs, and tickets never leave the computer unless you turn on Slack or GitHub |
| [Actions may be sent twice](docs/adr/0005-actions-may-be-sent-twice.md) | After a crash, a rare repeat is better than a message that is silently lost |
| [Evaluation data is kept apart](docs/adr/0007-keep-evaluation-data-isolated.md) | If test tickets were in the knowledge base, the results would look better than they are |
| [The review check is calibrated separately](docs/adr/0009-calibrate-the-review-check.md) | The LLM is always sure of itself, so only a measured threshold shows when to ask a person |
| [The public demo is recorded](docs/adr/0010-publish-a-recorded-demo.md) | A live one would need a paid server and logins |
| [The dataset's labels are the answers](docs/adr/0008-evaluate-against-dataset-labels.md) | They don't come from the LLM being tested, but some are wrong |

## Limitations

- **The evaluation is small and synthetic.** It uses 70 tickets that appear to be generated. The examples come from the same dataset and share its habits, so they may help less on real tickets. Only tickets that clearly fit a category were used, so real ones may also be harder.
- **The review check was measured on familiar ground.** Its tickets come from the same dataset as the examples. Real ones may agree less often with their examples, and then more of them need review: of the 24 incidents in the [recorded demo](https://sarthaksirohi.github.io/signaldesk/), which we wrote ourselves, 12 went to a person. One that was too vague to tell, "Something is off with my account", was accepted as billing. After changing the LLM, the prompt or the examples, choose the threshold again.
- **The benefit of reviews is not measured.** The evaluation leaves review entries out on purpose. In one live try, a review did change how a similar ticket was classified.
- **Error logs and P0 were not evaluated**, because the dataset has neither. The knowledge base has no error logs either, so more of them may need review.
- **Priority is often wrong**, so check it before relying on it to wake somebody up.
- **It is slow.** Incidents are classified one at a time, at about 6 seconds each on the hardware above.
- **Counts can be slightly too high**, because Kafka may deliver a message twice.
- **Slack was only tested against a local stand-in.** Creating a real GitHub Issue was tested.
- **There is no login.** Anyone who can reach the API can read and review incidents, and Docker opens it to your whole network. Use it only on a network you trust.

## Dataset and credit

The examples and test tickets come from [Customer Support Tickets](https://huggingface.co/datasets/Tobi-Bueck/customer-support-tickets) by Tobi-Bueck (Softoft), licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). We use the English tickets, non-commercially, and map the dataset's labels to our own. The dataset is downloaded by a script and is not part of this repository.

Its known weaknesses:

- The tickets appear to be synthetic.
- Some labels are wrong.
- Few tickets are about logging in: 150 of 16,338 English ones.
- No priority matches P0.

## The logging pipeline

SignalDesk reads its error logs from this pipeline, without changing it. Services publish structured logs to Kafka, a consumer validates and stores them in MongoDB, and a REST API searches them.

```text
Log creators -> Kafka topic `logs` -> Kafka consumer -> MongoDB
                                  \-> invalid messages -> `logs.DLQ`

API client -> Express logging API -> MongoDB queries
```

- **Asynchronous ingestion:** idempotent Kafka producers (`acks=all`) publish logs to a 3-partition topic, keyed by request ID.
- **Request tracing:** an `X-Request-ID` correlation ID is passed between services and stored with every log.
- **Validation and dead-letter queue (DLQ):** malformed or invalid events go to `logs.DLQ` with their source topic, partition, and offset.
- **Query API:** filter by level, service, request ID, and time range, with case-insensitive text search and paginated results.

| Service | URL |
|---|---|
| Logging API | http://localhost:8000 |
| Log creator 1 | http://localhost:3001 |
| Log creator 2 | http://localhost:3002 |

```bash
curl http://localhost:3001/current_time
curl "http://localhost:8000/logs?level=ERROR&limit=20"
```

Its own tests and load test run from the root folder:

```bash
npm install
npm test          # API integration tests; needs MongoDB at 127.0.0.1:27017 or MONGODB_TEST_URI
npm run loadtest  # k6 load test against the running stack
```

In an earlier load test of the pipeline alone, k6 ramped up to 75 virtual users over 2m15s against `GET /current_time`. Each request publishes a log to Kafka and waits for the acknowledgement. Its hardware was not recorded, and the numbers will vary with it.

| Metric | Result | Threshold |
|---|---|---|
| Requests | 71,483 | - |
| Throughput | ~530 req/s | - |
| p95 latency | 121 ms | < 1000 ms |
| Median latency | 57 ms | - |
| Error rate | 0.00% | < 1% |

More about the pipeline: [architecture](documentation/ARCHITECTURE.md), [API reference](documentation/API.md), and [operations and troubleshooting](documentation/OPERATIONS.md).

## Tech stack

- **SignalDesk:** TypeScript, Node.js, Express, Zod, KafkaJS, MongoDB Atlas Local (vector and keyword search), Ollama, Transformers.js, Vitest
- **Dashboard:** React, TypeScript, Vite, Testing Library
- **Pipeline:** Node.js, Express, KafkaJS, MongoDB with Mongoose, Mocha, k6
- **Both:** Apache Kafka, Docker Compose

## License

The code is under the [ISC License](LICENSE). The dataset is not part of this repository and has [its own license](#dataset-and-credit).
