# Third-party notices

ReimburseRAG is an independent TypeScript implementation; it does not vendor any third-party source code. It depends on:

- **Hono** and **@hono/node-server** — MIT — web framework / Node adapter.
- **@huggingface/transformers** — Apache-2.0 — local ONNX inference runtime.
- **Xenova/bge-small-zh-v1.5** — see the model card (BAAI bge-small-zh-v1.5) — local embedding model (q8 ONNX).
- **Xenova/bge-reranker-base** — see the model card (BAAI bge-reranker-base) — local cross-encoder reranker (q8 ONNX).
- **DeepSeek API** (`deepseek-chat`) — optional external LLM service; usage subject to DeepSeek's terms. API keys are never committed.
- Build/test tooling: TypeScript, tsx, Vitest, @types/node.

Model weights are downloaded at runtime from the configured Hugging Face endpoint into `.cache/transformers/` and are not committed. See the upstream repositories/model cards for exact licenses and versions.
