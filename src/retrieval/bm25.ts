import { tokenize } from "../text";
import type { Chunk } from "../types";

interface IndexedDoc {
  chunk: Chunk;
  tf: Map<string, number>;
  length: number;
}

export interface Bm25Hit {
  chunk: Chunk;
  score: number;
}

/** A compact BM25 implementation over mixed Chinese/ASCII tokens. */
export class Bm25Index {
  private docs: IndexedDoc[] = [];
  private df = new Map<string, number>();
  private avgdl = 0;
  private readonly k1: number;
  private readonly b: number;

  constructor(chunks: Chunk[], k1 = 1.5, b = 0.75) {
    this.k1 = k1;
    this.b = b;
    let totalLength = 0;
    for (const chunk of chunks) {
      const tokens = tokenize(`${chunk.title} ${chunk.section} ${chunk.content}`);
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      this.docs.push({ chunk, tf, length: tokens.length });
      totalLength += tokens.length;
    }
    this.avgdl = this.docs.length ? totalLength / this.docs.length : 0;
  }

  search(query: string, topK = 8): Bm25Hit[] {
    const qTokens = tokenize(query);
    if (!qTokens.length || !this.docs.length) return [];
    const N = this.docs.length;
    const scored: Bm25Hit[] = [];
    for (const doc of this.docs) {
      let score = 0;
      for (const t of new Set(qTokens)) {
        const f = doc.tf.get(t) ?? 0;
        if (!f) continue;
        const df = this.df.get(t) ?? 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        const denom = f + this.k1 * (1 - this.b + (this.b * doc.length) / (this.avgdl || 1));
        score += idf * ((f * (this.k1 + 1)) / denom);
      }
      if (score > 0) scored.push({ chunk: doc.chunk, score });
    }
    scored.sort((a, b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id));
    return scored.slice(0, topK);
  }
}
