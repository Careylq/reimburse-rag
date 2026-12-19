import fs from "node:fs";
import { tokenize, cosine } from "../text";

export interface Embedder {
  mode: "local" | "hash";
  model: string;
  embed(texts: string[]): Promise<number[][]>;
  similarity(a: number[], b: number[]): number;
}

function fnv1a(text: string, seed: number): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic fallback for unit tests / no-model smoke. NOT semantic. */
export class HashEmbedder implements Embedder {
  readonly mode = "hash" as const;
  readonly model = "hash-256";
  readonly dim: number;

  constructor(dim = 256) {
    this.dim = dim;
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => {
      const vec = new Array<number>(this.dim).fill(0);
      for (const token of tokenize(text)) {
        const h = fnv1a(token, 7);
        const idx = h % this.dim;
        vec[idx] += h & 1 ? 1 : -1;
      }
      const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
      return norm > 0 ? vec.map((v) => v / norm) : vec;
    });
  }

  similarity(a: number[], b: number[]): number {
    return cosine(a, b);
  }
}

interface LocalEmbedderOptions {
  model: string;
  hfEndpoint: string;
  cacheDir: string;
}

/** Local bge-small-zh-v1.5 (ONNX q8) via transformers.js; 512-d normalized vectors. */
export class LocalEmbedder implements Embedder {
  readonly mode = "local" as const;
  readonly model: string;
  private readonly hfEndpoint: string;
  private readonly cacheDir: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private extractorPromise: Promise<any> | null = null;

  constructor(opts: LocalEmbedderOptions) {
    this.model = opts.model;
    this.hfEndpoint = opts.hfEndpoint;
    this.cacheDir = opts.cacheDir;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async getExtractor(): Promise<any> {
    if (!this.extractorPromise) {
      this.extractorPromise = (async () => {
        fs.mkdirSync(this.cacheDir, { recursive: true });
        const tf = await import("@huggingface/transformers");
        tf.env.remoteHost = this.hfEndpoint;
        tf.env.cacheDir = this.cacheDir;
        tf.env.allowRemoteModels = true;
        return tf.pipeline("feature-extraction", this.model, { dtype: "q8" });
      })();
    }
    return this.extractorPromise;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (!texts.length) return [];
    const extractor = await this.getExtractor();
    const output = await extractor(texts, { pooling: "mean", normalize: true });
    const rows = output.tolist() as number[][];
    return rows;
  }

  similarity(a: number[], b: number[]): number {
    return cosine(a, b);
  }
}

export function createEmbedder(opts: {
  mode: "local" | "hash";
  model: string;
  hfEndpoint: string;
  cacheDir: string;
}): Embedder {
  if (opts.mode === "hash") return new HashEmbedder();
  return new LocalEmbedder({
    model: opts.model,
    hfEndpoint: opts.hfEndpoint,
    cacheDir: opts.cacheDir,
  });
}
