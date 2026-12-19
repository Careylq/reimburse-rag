import { Bm25Index } from "./bm25";
import type { Embedder } from "./embeddings";
import { cosine } from "../text";
import type { Chunk, RankedChunk } from "../types";

export interface RetrievalDetails {
  lexicalCount: number;
  denseCount: number;
  fusedCount: number;
}

/**
 * Two recall arms (BM25 + dense cosine), RRF rank fusion and optional rerank.
 * The retriever is deliberately small and dependency-light; scores are exposed
 * on each candidate so the pipeline can be audited.
 */
export class HybridRetriever {
  readonly chunks: Chunk[];
  readonly embedder: Embedder;
  readonly rrfK: number;
  private readonly bm25: Bm25Index;
  private embeddings: number[][] | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(chunks: Chunk[], embedder: Embedder, rrfK = 60) {
    this.chunks = chunks;
    this.embedder = embedder;
    this.rrfK = rrfK;
    this.bm25 = new Bm25Index(chunks);
  }

  async init(): Promise<void> {
    if (this.embeddings) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const texts = this.chunks.map((c) => `${c.title} / ${c.section}\n${c.content}`);
        this.embeddings = await this.embedder.embed(texts);
      })();
    }
    await this.initPromise;
  }

  /** BM25 + dense → RRF fused candidate list (no cross-encoder yet). */
  async search(query: string, candidateK = 8): Promise<RankedChunk[]> {
    await this.init();
    if (!this.embeddings || this.embeddings.length !== this.chunks.length) {
      throw new Error("Retriever embeddings are not initialized");
    }
    const lexical = this.bm25.search(query, candidateK);
    const [qEmb] = await this.embedder.embed([query]);

    const dense = this.chunks
      .map((chunk, idx) => ({ chunk, score: this.embedder.similarity(qEmb, this.embeddings![idx]) }))
      .filter((x) => Number.isFinite(x.score))
      .sort((a, b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id))
      .slice(0, candidateK);

    const byId = new Map<string, RankedChunk>();
    const ensure = (chunk: Chunk): RankedChunk => {
      let row = byId.get(chunk.id);
      if (!row) {
        row = { chunk, bm25Score: 0, denseScore: 0, rrfScore: 0 };
        byId.set(chunk.id, row);
      }
      return row;
    };

    lexical.forEach((hit, idx) => {
      const row = ensure(hit.chunk);
      row.bm25Score = Number(hit.score.toFixed(6));
      row.rrfScore += 1 / (this.rrfK + idx + 1);
    });
    dense.forEach((hit, idx) => {
      const row = ensure(hit.chunk);
      row.denseScore = Number(hit.score.toFixed(6));
      row.rrfScore += 1 / (this.rrfK + idx + 1);
    });

    return [...byId.values()]
      .map((row) => ({ ...row, rrfScore: Number(row.rrfScore.toFixed(6)) }))
      .sort((a, b) => b.rrfScore - a.rrfScore || a.chunk.id.localeCompare(b.chunk.id))
      .slice(0, candidateK);
  }

  /**
   * Search multiple sub-queries and merge with a second RRF-style sum by chunk id.
   * Used for policy_multi questions. Falls back to a single query.
   */
  async searchMany(queries: string[], candidateK = 8): Promise<RankedChunk[]> {
    if (queries.length <= 1) return this.search(queries[0] ?? "", candidateK);
    const merged = new Map<string, RankedChunk>();
    for (const query of queries) {
      const hits = await this.search(query, candidateK);
      for (const hit of hits) {
        const existing = merged.get(hit.chunk.id);
        if (!existing) {
          merged.set(hit.chunk.id, { ...hit });
        } else {
          existing.rrfScore = Number((existing.rrfScore + hit.rrfScore).toFixed(6));
          existing.bm25Score = Math.max(existing.bm25Score, hit.bm25Score);
          existing.denseScore = Math.max(existing.denseScore, hit.denseScore);
        }
      }
    }
    return [...merged.values()]
      .sort((a, b) => b.rrfScore - a.rrfScore || a.chunk.id.localeCompare(b.chunk.id))
      .slice(0, candidateK);
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  return cosine(a, b);
}
