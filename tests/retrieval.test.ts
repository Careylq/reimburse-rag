import { describe, expect, it } from "vitest";
import { loadKnowledge } from "../src/knowledge";
import { Bm25Index } from "../src/retrieval/bm25";
import { HashEmbedder } from "../src/retrieval/embeddings";
import { HeuristicReranker } from "../src/retrieval/reranker";
import { HybridRetriever } from "../src/retrieval/hybrid";

const kb = loadKnowledge();

describe("knowledge and retrieval", () => {
  it("loads 9 policy docs into stable chunks", () => {
    expect(kb.documents.length).toBe(9);
    expect(kb.chunks.length).toBeGreaterThanOrEqual(25);
    const ids = kb.chunks.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(kb.chunks.some((c) => c.docId === "hotel-lodging" && c.section === "住宿标准")).toBe(true);
  });

  it("BM25 finds the hotel standard section", () => {
    const index = new Bm25Index(kb.chunks);
    const hits = index.search("上海酒店住宿标准每晚上限", 5);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].chunk.docId).toBe("hotel-lodging");
    expect(hits[0].chunk.section).toBe("住宿标准");
  });

  it("hybrid search returns RRF-fused ranked chunks", async () => {
    const retriever = new HybridRetriever(kb.chunks, new HashEmbedder(), 60);
    await retriever.init();
    const hits = await retriever.search("上海酒店住宿标准", 8);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].chunk.docId).toBe("hotel-lodging");
    expect(hits[0].rrfScore).toBeGreaterThan(0);
  });

  it("heuristic reranker puts the relevant chunk first", async () => {
    const retriever = new HybridRetriever(kb.chunks, new HashEmbedder(), 60);
    await retriever.init();
    const candidates = await retriever.search("上海酒店住宿标准", 8);
    const ranked = await new HeuristicReranker().rerank("上海酒店住宿标准", candidates, 3);
    expect(ranked[0].chunk.docId).toBe("hotel-lodging");
  });
});
