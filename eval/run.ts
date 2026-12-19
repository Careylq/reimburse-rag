import fs from "node:fs";
import path from "node:path";
import { createRuntime, isPolicyRoute } from "../src/engine";
import { PATHS } from "../src/config";
import type { AnswerResult } from "../src/types";

interface EvalCase {
  id: string;
  query: string;
  expectedRoute: string;
  expectedRefused: boolean;
  expectedDocs: string[];
  mustIncludeAny: string[];
}

interface Row {
  id: string;
  query: string;
  expectedRoute: string;
  actualRoute: string;
  routeHit: boolean;
  expectedRefused: boolean;
  actualRefused: boolean;
  refusedHit: boolean;
  expectedDocs: string[];
  citationDocs: string[];
  citationHitAny: boolean | null;
  citationCoverageAll: number | null;
  mustIncludeAny: string[];
  keywordHit: boolean;
  answer: string;
  traceId: string;
  latencyMs: number;
  timings: AnswerResult["timings"];
  usage: AnswerResult["usage"];
  degraded: boolean;
  degradedReason?: string;
  refused: boolean;
  hardPass: boolean;
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, rank))];
}

function mean(values: number[]): number {
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;
}

async function main(): Promise<void> {
  const offline = process.argv.includes("--no-llm");
  const casesPath = path.join(PATHS.root, "eval", "cases.jsonl");
  const cases = fs
    .readFileSync(casesPath, "utf8")
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line) as EvalCase);

  const runtime = await createRuntime(offline ? { llmMode: "offline" } : {});
  const info = runtime.info();
  console.log(
    `[eval] n=${cases.length} | docs=${info.docs} chunks=${info.chunks} | llm=${info.model.llmMode} | embedding=${info.model.embeddingMode} | reranker=${info.model.rerankerMode}`,
  );

  const rows: Row[] = [];
  let i = 0;
  for (const c of cases) {
    i += 1;
    const result = await runtime.ask(c.query);
    const citationDocs = [...new Set(result.citations.map((x) => x.docId))];
    const hitAny =
      c.expectedDocs.length === 0
        ? null
        : c.expectedDocs.some((d) => citationDocs.includes(d));
    const coverageAll =
      c.expectedDocs.length === 0
        ? null
        : c.expectedDocs.filter((d) => citationDocs.includes(d)).length / c.expectedDocs.length;
    const keywordHit =
      c.mustIncludeAny.length === 0 || c.mustIncludeAny.some((k) => result.answer.includes(k));
    const routeHit = result.route === c.expectedRoute;
    const refusedHit = result.refused === c.expectedRefused;
    const hardPass = routeHit && refusedHit && (hitAny === null || hitAny) && keywordHit;
    rows.push({
      id: c.id,
      query: c.query,
      expectedRoute: c.expectedRoute,
      actualRoute: result.route,
      routeHit,
      expectedRefused: c.expectedRefused,
      actualRefused: result.refused,
      refusedHit,
      expectedDocs: c.expectedDocs,
      citationDocs,
      citationHitAny: hitAny,
      citationCoverageAll: coverageAll,
      mustIncludeAny: c.mustIncludeAny,
      keywordHit,
      answer: result.answer,
      traceId: result.traceId,
      latencyMs: result.latencyMs,
      timings: result.timings,
      usage: result.usage,
      degraded: result.degraded,
      degradedReason: result.degradedReason,
      refused: result.refused,
      hardPass,
    });
    console.log(
      `  ${String(i).padStart(2, "0")}/${cases.length} ${c.id} ${routeHit ? "route:OK" : "route:MISS"} ` +
        `cited=[${citationDocs.join(",")}] kw=${keywordHit ? "OK" : "MISS"} ${result.latencyMs.toFixed(0)}ms` +
        (hardPass ? "" : "  <-- CHECK"),
    );
  }

  const n = rows.length;
  const routeHits = rows.filter((r) => r.routeHit).length;
  const refusedHits = rows.filter((r) => r.refusedHit).length;
  const keywordHits = rows.filter((r) => r.keywordHit).length;
  const hardPasses = rows.filter((r) => r.hardPass).length;
  const retrievalRows = rows.filter((r) => r.citationHitAny !== null);
  const citationAny = retrievalRows.filter((r) => r.citationHitAny).length;
  const coverage = retrievalRows.filter((r) => r.citationCoverageAll !== null);
  const citationAll = coverage.filter((r) => (r.citationCoverageAll ?? 0) === 1).length;
  const latencies = rows.map((r) => r.latencyMs);
  const tokens = rows.reduce((s, r) => s + (r.usage?.totalTokens ?? 0), 0);

  const summary = {
    n,
    route: { hits: routeHits, accuracy: routeHits / n },
    refusal: { hits: refusedHits, accuracy: refusedHits / n },
    retrievalCases: retrievalRows.length,
    citationAnyExpectedDoc: { hits: citationAny, rate: retrievalRows.length ? citationAny / retrievalRows.length : null },
    citationAllExpectedDocs: { hits: citationAll, rate: retrievalRows.length ? citationAll / retrievalRows.length : null },
    keywordHit: { hits: keywordHits, rate: keywordHits / n },
    hardPass: { hits: hardPasses, rate: hardPasses / n },
    latencyMs: {
      mean: Number(mean(latencies).toFixed(2)),
      p50: percentile(latencies, 50),
      p90: percentile(latencies, 90),
      p95: percentile(latencies, 95),
      max: Math.max(...latencies),
    },
    totalTokens: tokens,
  };

  const report = {
    generatedAt: new Date().toISOString(),
    dataset: "eval/cases.jsonl",
    offline,
    runtime: info,
    summary,
    rows,
  };
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  fs.mkdirSync(path.join(PATHS.root, "eval", "reports"), { recursive: true });
  const latestPath = path.join(PATHS.root, "eval", "reports", "latest.json");
  const stampedPath = path.join(PATHS.root, "eval", "reports", `eval_${stamp}.json`);
  fs.writeFileSync(latestPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  fs.writeFileSync(stampedPath, JSON.stringify(report, null, 2) + "\n", "utf8");

  console.log("\n=== Summary ===");
  console.log(`route accuracy      : ${routeHits}/${n} = ${((routeHits / n) * 100).toFixed(2)}%`);
  console.log(`refusal accuracy    : ${refusedHits}/${n} = ${((refusedHits / n) * 100).toFixed(2)}%`);
  console.log(
    `citation any doc    : ${citationAny}/${retrievalRows.length} = ${retrievalRows.length ? ((citationAny / retrievalRows.length) * 100).toFixed(2) : "n/a"}%`,
  );
  console.log(
    `citation all docs   : ${citationAll}/${retrievalRows.length} = ${retrievalRows.length ? ((citationAll / retrievalRows.length) * 100).toFixed(2) : "n/a"}%`,
  );
  console.log(`keyword hit         : ${keywordHits}/${n} = ${((keywordHits / n) * 100).toFixed(2)}%`);
  console.log(`hard pass           : ${hardPasses}/${n} = ${((hardPasses / n) * 100).toFixed(2)}%`);
  console.log(
    `latency ms          : mean=${summary.latencyMs.mean} p50=${summary.latencyMs.p50} p90=${summary.latencyMs.p90} max=${summary.latencyMs.max}`,
  );
  console.log(`total tokens        : ${tokens}`);
  console.log(`report              : ${path.relative(PATHS.root, latestPath)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
