# Keep evaluation data isolated from the knowledge base

If evaluation items or close copies are searchable, retrieval becomes a lookup and RAG looks better than it is. We therefore keep all 105 evaluation items out of the knowledge base and remove knowledge base tickets that nearly match them.

## Consequences

- Evaluation searches only seed entries, so reviews cannot change the results between runs.
- The threshold is chosen on 35 items, and the other 70 are used only for the final comparison.
