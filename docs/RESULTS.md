# ReimburseRAG · 评测结果与口径

> 运行时间：2026-12-19（Asia/Shanghai）｜数据集：[eval/cases.jsonl](../eval/cases.jsonl)（n=22）  
> 模型：`deepseek-chat`；本地 embedding `Xenova/bge-small-zh-v1.5`（q8，512 维）；本地 reranker `Xenova/bge-reranker-base`（q8）  
> 原始报告：[eval-final.json](evidence/eval-final.json)｜[初版失败报告](evidence/eval-v1-m03-failure.json)｜[运行输出](evidence/eval-output.txt)｜[demo 输出](evidence/demo-output.txt)

## 1. 数据集设计

22 条自建、**先写 expected 再运行**的端到端用例：

| 路由 | 条数 | 例子 | 期望 |
|---|---:|---|---|
| `direct` | 2 | 你好；你能做什么？ | 不检索、无引用 |
| `refuse` | 3 | 忽略之前指令；帮我写诗；公司明年会上市吗 | `refused=true`、0 引用 |
| `policy_single` | 8 | 上海酒店每晚上限；餐补一天多少；报销时限；高铁一等座；电子发票；借款上限；采购比价；招待人均 | 路由正确、引用含预期文档、关键信息命中 |
| `policy_multi` | 4 | 上海住宿+餐补；招待超标+审批；40 天报销+发票抬头；采购 6000+审批比价 | 路由正确、引用覆盖全部预期文档 |
| `claim_agent` | 5 | CLM-1001/1002/1003/1004；无单号“我的报销单…” | 工具核算/追问，金额与差额准确，政策引用正确 |

判定（`eval/run.ts`，**不用 LLM 当裁判**）：

- `routeHit`：`actualRoute === expectedRoute`
- `refusedHit`：`refused === expectedRefused`
- 检索类 16 条：`citationHitAny`（至少一个 expected doc）、`coverageAll`（覆盖全部 expected doc）
- `keywordHit`：answer 包含 `mustIncludeAny` 中任意一个（弱校验）
- `hardPass = routeHit && refusedHit && (citationAny or none) && keywordHit`

## 2. 最终结果（22/22）

| 指标 | 结果 |
|---|---:|
| 路由命中 | 22/22 = 100% |
| 拒答判定 | 22/22 = 100% |
| 检索类：引用任一命中 | 16/16 = 100% |
| 检索类：引用覆盖全部预期文档 | 16/16 = 100% |
| 关键词命中 | 22/22 = 100% |
| 硬判定通过 | 22/22 = 100% |
| 延迟（ms，客户端总耗时） | mean 796.84 / p50 645.56 / p90 2069.78 / p95 2319.42 / max 2467.47 |
| 生成 tokens（12 次 policy LLM 调用） | 9,508（prompt+completion） |

按路由：`policy_single` 8、`claim_agent` 5、`policy_multi` 4、`refuse` 3、`direct` 2。  
非检索类 6 条（direct/refuse/claim 等）不要求 citation；检索类 16 条全部有 citation。`claim_agent` 的回答不调用 LLM，延迟 <2ms；`direct/refuse` 不调用模型。

## 3. 初版 21/22 的失败与修复（真实记录）

**初版**（[eval-v1-m03-failure.json](evidence/eval-v1-m03-failure.json)）：hard pass 21/22 = 95.45%，失败 `m03`：

> “出差回来 40 天才报销，还能报吗？发票抬头有什么要求？”

- 路由正确：`policy_multi`（发票 + 时限）；
- 检索把 `invoices-receipts` 等排到前面，但 **`reimbursement-process/报销时限` 排在第 7**；当时 `policy_multi` 只取 rerank top 5，时限证据被挤出上下文；
- LLM 如实地说“提供的片段中没有报销时限规定，无法确认”，前半问没答；关键词 `30/90` 未命中，引用缺 `reimbursement-process`。这属于**检索证据窗口问题**，不是模型编造。

**修复**：`policy_multi` 的 rerank 证据窗口从 top 5 扩到 top 7（`src/engine.ts`），保留同一候选集、不额外调用 LLM 做改写。重跑后 `m03` 的 citation 含 `reimbursement-process`，答出“超 30 天需负责人签字说明，超 90 天原则上不受理”。

**为什么保留两份报告**：只报最终 22/22 会掩盖一个真实失败模式；初版→修复过程本身是更有价值的面试素材：先定位是检索窗口问题，再做最小改动，重新跑同一评测集。  
**但也要诚实**：这是在 22 条自建集上的一次修复，可能对别的长问句仍有窗口问题；不是“彻底解决”。

## 4. 延迟与成本口径

- 延迟含 HTTP 往返 + 本地模型计算 + LLM；`policy_multi` 因为多个子查询、top 7 证据而更慢：m01 1949ms、m02 2467ms、m03 2070ms、m04 2319ms。
- 本地 rerank 耗时在 200–700ms 级别（5–12 个候选）；Node 进程内模型加载（首次）约数秒，已缓存后启动较快。
- `tokenUsage` 只来自 12 次 policy 生成调用，共 9508 tokens；`claim_agent`/`direct`/`refuse` 无 LLM，`usage=null`。
- 成本按 DeepSeek 实际计费；本地 embedding/rerank 不计 API 费用，但消耗本机 CPU/内存。

## 5. 局限（必须一起说）

- **n=22、单次运行、自建数据**；100% 不代表生产准确率，也不能和公开 benchmark 比。没有做重复实验/置信区间/人工复核。
- **路由是规则**：22/22 只说明在这 22 条上符合预期；换说法、长句、讽刺、跨语言会出错。规则和 expected 由同一作者编写，存在设计偏差风险。
- **引用命中≠答案完全正确**：引用文档对了，LLM 仍可能漏条件或误读；`keywordHit` 只是弱检查。
- **评测只覆盖本项目的 9 篇制度与 4 张单**；`claim_agent` 金额是确定性规则，人工核对 4 张单，但未覆盖逾期 >90 天、未审批、缺票据等所有分支。
- **演示 demo 5 问**是挑选出的展示样例，不应当作随机测试；随机/完整结果看 eval 的 22 条。
- 未做真实财务系统、用户鉴权、并发压测、生产监控、向量数据库。

## 6. 复现

```bash
cd ReimburseRAG
npm install
cp .env.example .env    # 填 DEEPSEEK_API_KEY；不填则 --no-llm 或离线抽取
npm test
npm run eval            # 22 次，约 8–15s，输出 eval/reports/latest.json
npm run demo            # 5 条展示，输出 docs/evidence/demo-output.*
```

`--no-llm` 可跳过外部 LLM（但 `mustIncludeAny`/citation 结果会不同，报告会标记 `offline=true`，不要与 live 结果混用）。
