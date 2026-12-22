# Keep evaluation data isolated from the knowledge base

If evaluation items or close copies are searchable, retrieval becomes a lookup and RAG looks better than it is. We therefore keep all 150 hand-labelled items out of the knowledge base, remove knowledge base tickets that nearly match them, and never share an error template between the two.

## Consequences

- Evaluation searches only seed entries, so reviews cannot change the results between runs.
- The labelling file hides the dataset's own labels, so the hand labels stay independent.
- The threshold is chosen on 50 items, and the other 100 are used only for the final comparison.
