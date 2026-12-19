import fs from "node:fs";
import { tokenize, uniqueTokens } from "../text";
import type { Chunk, RankedChunk } from "../types";

export interface RerankResult {
  chunk: Chunk;
  score: number;
}

export interface Reranker {
  mode: "local" | "heuristic";
  model: string;
  rerank(query: string, candidates: RankedChunk[], topN: number): Promise<RerankResult[]>;
}

/** Lightweight lexical fallback: query-term coverage + section/title match. */
export class HeuristicReranker implements Reranker {
  readonly mode = "heuristic" as const;
  readonly model = "heuristic-lexical";

  async rerank(query: string, candidates: RankedChunk[], topN: number): Promise<RerankResult[]> {
    const q = uniqueTokens(query);
    const qSet = new Set(q);
    const scored = candidates.map((c) => {
      const docTokens = new Set(tokenize(`${c.chunk.title} ${c.chunk.section} ${c.chunk.content}`));
      let covered = 0;
      for (const t of qSet) if (docTokens.has(t)) covered += 1;
      const coverage = q.length ? covered / q.length : 0;
      const sectionHit = q.some((t) => t.length >= 2 && c.chunk.section.toLowerCase().includes(t)) ? 0.12 : 0;
      const titleHit = q.some((t) => t.length >= 2 && c.chunk.title.toLowerCase().includes(t)) ? 0.06 : 0;
      return { chunk: c.chunk, score: Number((coverage + sectionHit + titleHit + c.rrfScore * 0.01).toFixed(6)) };
    });
    scored.sort((a, b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id));
    return scored.slice(0, topN);
  }
}

interface LocalRerankerOptions {
  model: string;
  hfEndpoint: string;
  cacheDir: string;
  maxLength?: number;
}

/** bge-reranker-base (XLM-R cross-encoder, ONNX q8) via transformers.js. */
export class LocalReranker implements Reranker {
  readonly mode = "local" as const;
  readonly model: string;
  private readonly hfEndpoint: string;
  private readonly cacheDir: string;
  private readonly maxLength: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private loader: Promise<{ tokenizer: any; model: any }> | null = null;

  constructor(opts: LocalRerankerOptions) {
    this.model = opts.model;
    this.hfEndpoint = opts.hfEndpoint;
    this.cacheDir = opts.cacheDir;
    this.maxLength = opts.maxLength ?? 512;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async load(): Promise<{ tokenizer: any; model: any }> {
    if (!this.loader) {
      this.loader = (async () => {
        fs.mkdirSync(this.cacheDir, { recursive: true });
        const tf = await import("@huggingface/transformers");
        tf.env.remoteHost = this.hfEndpoint;
        tf.env.cacheDir = this.cacheDir;
        tf.env.allowRemoteModels = true;
        const tokenizer = await tf.AutoTokenizer.from_pretrained(this.model);
        const model = await tf.AutoModelForSequenceClassification.from_pretrained(this.model, {
          dtype: "q8",
        });
        return { tokenizer, model };
      })();
    }
    return this.loader;
  }

  async rerank(query: string, candidates: RankedChunk[], topN: number): Promise<RerankResult[]> {
    if (!candidates.length) return [];
    const { tokenizer, model } = await this.load();
    const scored: RerankResult[] = [];
    for (const candidate of candidates) {
      const documentText = `${candidate.chunk.title} / ${candidate.chunk.section}\n${candidate.chunk.content}`;
      const inputs = await tokenizer(query, {
        text_pair: documentText,
        padding: true,
        truncation: true,
        max_length: this.maxLength,
      });
      const output = await model(inputs);
      const logit = Number(Array.from(output.logits.data as Float32Array)[0] ?? 0);
      const score = 1 / (1 + Math.exp(-logit));
      scored.push({ chunk: candidate.chunk, score: Number(score.toFixed(6)) });
    }
    scored.sort((a, b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id));
    return scored.slice(0, topN);
  }
}

export function createReranker(opts: {
  mode: "local" | "heuristic";
  model: string;
  hfEndpoint: string;
  cacheDir: string;
}): Reranker {
  if (opts.mode === "heuristic") return new HeuristicReranker();
  return new LocalReranker({
    model: opts.model,
    hfEndpoint: opts.hfEndpoint,
    cacheDir: opts.cacheDir,
  });
}
