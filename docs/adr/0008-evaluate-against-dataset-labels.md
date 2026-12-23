# Evaluate against the dataset's own labels

The original plan was to hand-label 150 items (105 tickets and 45 synthetic error logs). The maintainer had no time for that, so the 105 evaluation items are tickets already labelled by the dataset's authors, mapped to our categories and priorities. The labels don't come from the LLM being tested, which an answer sheet needs. The 45 error templates are kept for trying the LLM on error logs, but they have no labels, so they are not scored.

## Considered Options

- **Hand labels**: the most trustworthy, but they need more than an hour of careful work.
- **Labels from another LLM**: rejected, because two LLMs can share the same mistakes and score them as correct.

## Consequences

- Some dataset labels are wrong, so a correct answer can be scored as wrong.
- The knowledge base carries labels from the same dataset, so the RAG methods may look better than they are.
- Results say nothing about error logs or P0, because no evaluation item has either.
- Only clearly mapped tickets are evaluated, so real tickets may be harder.
- Results must be reported as agreement with the dataset's labels, never as hand-labelled accuracy.
