import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { RuntimeOptions } from "./types";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const PATHS = {
  root: ROOT,
  knowledgeDir: path.join(ROOT, "data", "knowledge"),
  claimsPath: path.join(ROOT, "data", "claims.json"),
  publicDir: path.join(ROOT, "public"),
  cacheDir: path.join(ROOT, ".cache", "transformers"),
};

/** Minimal .env loader (KEY=VALUE; # comments). Never logs values. */
export function loadDotEnv(file = path.join(ROOT, ".env")): void {
  if (!fs.existsSync(file)) return;
  const raw = fs.readFileSync(file, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

export function defaultOptions(overrides: Partial<RuntimeOptions> = {}): RuntimeOptions {
  loadDotEnv();
  const env = process.env;
  return {
    embeddingMode: env.EMBEDDING_MODE === "hash" ? "hash" : "local",
    rerankerMode: env.RERANKER_MODE === "heuristic" ? "heuristic" : "local",
    llmMode: env.LLM_MODE === "offline" ? "offline" : "auto",
    topK: Number(env.RETRIEVAL_TOP_K ?? 8),
    rerankTopN: Number(env.RERANK_TOP_N ?? 5),
    candidateK: Number(env.RETRIEVAL_CANDIDATE_K ?? 12),
    rrfK: Number(env.RRF_K ?? 60),
    chunkMaxChars: Number(env.CHUNK_MAX_CHARS ?? 420),
    chunkOverlap: Number(env.CHUNK_OVERLAP ?? 60),
    embeddingModel: env.EMBEDDING_MODEL ?? "Xenova/bge-small-zh-v1.5",
    rerankerModel: env.RERANKER_MODEL ?? "Xenova/bge-reranker-base",
    hfEndpoint: env.HF_ENDPOINT ?? "https://hf-mirror.com",
    cacheDir: env.TRANSFORMERS_CACHE_DIR ?? PATHS.cacheDir,
    llmModel: env.DEEPSEEK_MODEL ?? "deepseek-chat",
    llmBaseUrl: env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com",
    llmApiKey: env.DEEPSEEK_API_KEY ?? "",
    ...overrides,
  };
}

export function hasLlmKey(opts: RuntimeOptions): boolean {
  return Boolean(opts.llmApiKey.trim());
}
