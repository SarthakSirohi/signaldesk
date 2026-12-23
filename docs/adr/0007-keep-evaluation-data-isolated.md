# Keep evaluation data isolated from the knowledge base

If evaluation items or close copies are searchable, retrieval becomes a lookup and RAG looks better than it is. We therefore keep all 105 evaluation items out of the knowledge base and remove knowledge base tickets that nearly match them.

## Consequences

- Evaluation searches only seed entries, so reviews cannot change the results between runs.
- The threshold is chosen on 35 items, and the other 70 are used only for the final comparison.

## The near-copy rule

Similarity is the number of different words that two texts share, divided by the number of different words in either (Jaccard similarity). Case and punctuation are ignored. A ticket is a near copy of an evaluation item when the similarity is above 45%.

We chose 45% by reading pairs around it. At 49%, `ticket-6629` and `ticket-9531` still report the same outage in other words, so the first cut-off of 60% would have leaked such tickets. The pairs we read between 40% and 47% were different tickets with similar phrases. The rule can't catch a ticket that was reworded with almost entirely different words.

The same rule keeps near copies of each other out of the knowledge base, so that one ticket can't fill several of the 5 examples. The evaluation items themselves were selected earlier with a cut-off of 60% between them.
