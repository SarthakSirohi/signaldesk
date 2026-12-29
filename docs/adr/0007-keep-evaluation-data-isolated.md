# Keep evaluation data isolated from the knowledge base

If evaluation items or close copies are searchable, retrieval becomes a lookup and RAG looks better than it is. We therefore keep all 105 evaluation items out of the knowledge base and remove knowledge base tickets that nearly match them.

## Consequences

- Evaluation searches only seed entries, so a review is never used as an example there. Reviews can still shift keyword rankings a little, because BM25 weighs words by how common they are in the whole index. Compare methods before reviews are added, or on a knowledge base without them.
- A reviewed ticket may resemble an evaluation item. The check for leaked items therefore looks only at seed entries.
- 35 items are for trying out changes, and the other 70 are used only for the final comparison. The threshold was first chosen on the 35, and now on seed entries (ADR 0009).

## The near-copy rule

A ticket is a near copy of an evaluation item when either of these is true:

- **Words:** they share more than 40% of their words. This is the number of different words in both texts, divided by the number of different words in either (Jaccard similarity). Case and punctuation are ignored.
- **Meaning:** the cosine similarity of their embeddings is above 0.90.

We chose both cut-offs by reading pairs around them. Counting words alone missed rewordings: `ticket-13629` and `ticket-23241` describe the same login problem with only 30% shared words, but their meaning is 0.945 alike. `ticket-10522` and `ticket-12259` are a reworded pair at 42% shared words. Just below 0.90, the pairs we read share a topic but are separate tickets.

The dataset returns to the same few topics often, so the knowledge base still holds tickets that resemble evaluation items. This may make the RAG methods look better than they would on real tickets.

The words rule also keeps tickets that repeat each other out of the knowledge base, so that one ticket can't fill several of the 5 examples. This leaves fewer than 120 entries for `auth`. The evaluation items themselves were selected earlier, with a cut-off of 60% shared words between them.
