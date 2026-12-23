# Use the Tobi-Bueck support-ticket dataset

We use the English rows of [Tobi-Bueck/customer-support-tickets](https://huggingface.co/datasets/Tobi-Bueck/customer-support-tickets) because it is free, large, and has queue, tag and priority labels that can be mapped to ours. Its licence is CC BY-NC 4.0, so we credit it, use it non-commercially, and download it by script instead of committing it.

## Consequences

- The tickets appear to be synthetic, so results may not carry over to real tickets.
- `auth` is thinly covered: only 150 of 16,338 English rows are tagged `Login`.
- There is no equivalent of P0. High, medium and low map to P1, P2 and P3, and P0 examples come only from synthetic error logs.
- Some labels are noisy, which limits how far the evaluation can be trusted (ADR 0008).
