import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { PATHS } from "./config";
import { createRuntime } from "./engine";

const runtime = await createRuntime();
const info = runtime.info();
const app = new Hono();

const STATIC: Record<string, { file: string; type: string }> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "app.js", type: "application/javascript; charset=utf-8" },
  "/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" },
};

for (const [route, meta] of Object.entries(STATIC)) {
  app.get(route, (c) => {
    const file = path.join(PATHS.publicDir, meta.file);
    if (!fs.existsSync(file)) return c.text(`Missing frontend file: ${meta.file}`, 500);
    c.header("content-type", meta.type);
    return c.body(fs.readFileSync(file, "utf8"));
  });
}

app.get("/api/health", (c) =>
  c.json({
    status: "ok",
    service: "reimburse-rag",
    docs: info.docs,
    chunks: info.chunks,
    claims: info.claims,
    model: info.model,
    llmConfigured: info.llmConfigured,
  }),
);

app.get("/api/info", (c) =>
  c.json({
    docs: info.docs,
    chunks: info.chunks,
    claims: info.claims,
    model: info.model,
    llmConfigured: info.llmConfigured,
    notes: [
      "ReimburseRAG 是独立编写的 TypeScript RAG 演示，不是生产系统。",
      "本地模型 bge-small-zh-v1.5 + bge-reranker-base；LLM 可接 DeepSeek，也可离线抽取。",
      "报销单核算为本地示例数据与规则，不连接真实财务系统。",
    ],
  }),
);

app.post("/api/chat", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "请求体必须是 JSON" }, 400);
  }
  const message =
    body && typeof body === "object" && "message" in body ? String((body as { message: unknown }).message ?? "") : "";
  if (!message.trim()) return c.json({ error: "message 不能为空" }, 400);
  if (message.length > 1000) return c.json({ error: "问题过长，请控制在 1000 字以内" }, 400);
  try {
    const result = await runtime.ask(message);
    return c.json(result);
  } catch (err) {
    console.error("[chat] error:", err instanceof Error ? err.message : String(err));
    return c.json({ error: "服务暂时不可用，请稍后重试" }, 500);
  }
});

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port });
console.log(`ReimburseRAG listening on http://127.0.0.1:${port}`);
console.log(
  `docs=${info.docs} chunks=${info.chunks} claims=${info.claims} llm=${info.model.llmMode} embedding=${info.model.embeddingMode} reranker=${info.model.rerankerMode}`,
);
