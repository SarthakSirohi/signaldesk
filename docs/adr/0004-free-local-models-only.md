# Only free models running locally

There is no budget for paid APIs, so the LLM runs in Ollama on the Windows host and embeddings run inside the Node.js services. The development machine has a GTX 1650 with 4 GB of VRAM, so we chose a 4B LLM and process one incident at a time.

## Considered Options

- **`qwen3:4b`**: rejected because, when checked in December 2026, that tag was the same build as `qwen3:4b-thinking`. Turning thinking off might not work reliably, and thinking would slow every call.
- **`qwen3:4b-instruct`**: chosen. It is the same size and is not the thinking build.
