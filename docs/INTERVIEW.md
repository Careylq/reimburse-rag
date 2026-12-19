# ReimburseRAG · 面试讲解与追问

> 用法：先背 60 秒骨架，再按“证据/数字/边界”展开 3 分钟；所有数字都能在 `docs/evidence/` 找到，不要临场编。

## 60 秒版本

> 这是我独立写的 TypeScript 企业报销 RAG 助手。主要解决两类问题：一是差旅、住宿、餐补、发票、招待这些政策问答；二是给一张报销单，按制度算可报多少、差多少。
>
> 政策问题先做路由：问候直接答、越界/注入拒答、单条款走混合检索、多条款先拆子问题再检索、带 `CLM-` 单号走工具核算。检索是 BM25 加 bge-small 稠密向量的 RRF 融合，再用 bge-reranker-base 做 Cross-Encoder 精排；回答带引用和 trace_id。报销单走确定性规则，不让 LLM 算钱。
>
> 我自建了 22 条评测，最终路由、拒答、引用覆盖和关键词全过；中间初版只有 21/22：多条件长问题里“报销时限”证据排第 7，被 top 5 窗口挤掉，后来把 multi 的证据窗口扩到 7 并重跑通过。它是小样本演示，不是生产系统；下一步我会补更大评测、模型路由兜底和向量库。

## 3 分钟版本（按顺序讲）

1. **业务与边界**（20s）：9 篇制度、30 个切片、4 张示例单；政策问答 + 报销单核算 + 拒答。
2. **路由**（30s）：5 类 `direct/refuse/claim_agent/policy_single/policy_multi`；规则可测、可解释，零成本；局限是换说法可能错。举例：`报销单要在多久内提交` 走 policy_single，`CLM-1001 能报多少` 才走 claim_agent。
3. **检索**（45s）：BM25 中文 unigram/bigram；bge-small 512 维 cosine；RRF `1/(60+rank)` 因为 BM25 和 cosine 不同量纲；bge-reranker-base 精排；multi 问题拆子查询后合并 RRF；证据窗口 top 5 → multi top 7。
4. **生成与引用**（30s）：把 top 块编号进 prompt，要求只用片段、`[n]` 引用、不足说无法确认；引用直接来自检索块；没有 key 时离线抽取、LLM 失败回退，标 `degraded`。
5. **工具核算**（30s）：`getClaim → computeReimbursement`：酒店按城市分档、餐补按天、招待 150/人、个人抬头/未审批为 0；逐项 eligible/reduction，带 policyRefs；LLM 不参与算钱。
6. **评测与失败**（40s）：22 条预注册、规则判定、不用 LLM judge；初版 m03 失败 → 定位证据窗口 → 扩到 7 → 重跑 22/22；保留两份报告；n=22 单次，不代表线上。
7. **边界与下一步**（20s）：规则路由、内存向量、无鉴权/多轮；下一步模型兜底、向量库、扩评测。

## 10 个可能追问

### Q1：为什么用 TypeScript，不用 Python？
答：想验证不依赖 Python RAG 生态也能把链路搭起来；Node 端用 `@huggingface/transformers` 跑 bge-small/bge-reranker 的 ONNX 模型，Hono 提供 API，前端同语言；代价是 bge-reranker-base 首次下载约 279MB、Node 进程加载几秒，生产会拆成模型服务。不是说 TS 比 Python 好，是项目取舍。

### Q2：为什么用 RRF，不直接加权 BM25 和 cosine？
答：两个分数量纲不同，加权系数换 embedding 就失效；RRF 只看排名，稳。`1/(60+rank)` 是常用默认，不是调出来的；在本项目里 RRF 负责稳健融合，主要精度提升来自 Cross-Encoder 精排。多子查询会把同一 chunk 的 RRF 分相加。

### Q3：为什么要 rerank？用 embedding 再打一遍分不行吗？
答：embedding 是双塔、query/doc 分开编码，快但粗；Cross-Encoder 把 query+doc 拼在一起算一个相关性分，更准但贵，所以只对 top 12 候选做，取 top 5；multi 取 top 7。模型是 `bge-reranker-base`，与召回用的 `bge-small` 不是同一个模型。

### Q4：路由为什么用规则？换说法不就挂了？
答：这是有意的：5 类路由需要可测、可解释、零成本；规则 + 主题词典在自建 22 条上很稳；但它确实不泛化，下一步可以加模型分类兜底 + 置信度/追问。面试里如果问“你怎么知道路由对”，我会说：22 条里有 8 条 single、4 条 multi、5 条 claim、3 条 refuse、2 条 direct，并给了反例（报销单多久内提交≠claim）。不把 100% 说成通用意图准确率。

### Q5：为什么报销单不让 LLM 直接算？工具怎么设计？
答：金额必须可核验、可复现；LLM 做金额和规则容易漏条件。`claim_agent` 只读 `data/claims.json` 的本地示例单，`computeReimbursement` 是纯函数：分档上限、天数、发票抬头、是否事前审批都是显式规则；LLM 不参与算钱；结果逐项列 `claimed/eligible/reduction/notes` 并映射 policyRefs 成 citation。边界是示例数据、没有真实财务/审批流。

### Q6：LLM 出现幻觉怎么办？怎么保证引用真实？
答：三层：① 检索只把 top 块给它，要求只用片段并 `[n]` 引用；② 引用对象是真实 chunk，不是让模型编；③ 不足时 prompt 要求说“无法确认”，离线/调用失败有抽取回退，标 `degraded`。但不是 RAGAS 级保证：关键词只是弱校验，没有逐句 entailment。m03 初版就是模型诚实说“片段没有时限规定”，说明“无证据不乱答”生效，但检索窗口不够。

### Q7：初版失败和修复具体讲一下？
答：22 条初版 21/22；`m03` 问“出差回来 40 天才报销，还能报吗？发票抬头有什么要求？”路由 multi 对，但 re-rank 后 `reimbursement-process/报销时限` 排第 7，被 top 5 截掉；LLM 说无法确认。我判断是证据窗口而不是路由/模型问题：路由含 invoice+process，候选中 process 已在第 5（fused），rerank 排 7。把 multi 的 topN 从 5 放宽到 7，不改语义，重跑 m03 过、22/22；两份报告都在 `docs/evidence/`。下一步是多条件问题做更稳的子查询粒度/上下文预算，不靠一味放宽。

### Q8：22 条 100% 能说明什么？不能说明什么？
答：能说明这套代码在本项目 9 篇制度、4 张单、22 条预注册用例上完整跑通，路由/拒答/引用/关键信息符合预期，且失败修复可追溯。不能说明线上准确率、通用泛化、LLM 答案逐句正确；n 小、单次、同一作者写 expected、规则路由与 expected 可能同源。下一步：扩到 100+、人工标注、盲测、重复实验、分类型错误分析。

### Q9：如果知识库到 10 万块 / 高并发，哪里会先坏？
答：现在是内存精确 cosine + Node 进程内模型；30 块没问题，10 万块要先换 Qdrant/pgvector/FAISS + HNSW/IVF ANN，embedding/rerank 拆服务或批处理；API 层加队列/限流/缓存；LLM 成本和超时要有预算；观测要从 trace_id 落库+指标面板。这是“下一步”，我没把它写成已做。

### Q10：为什么用了 9 篇虚构制度？数据怎么保证干净？
答：项目目标是展示端到端 RAG 工程，不是做生产知识库；所有制度/报销单是自建虚构数据，避免抓取/版权/隐私问题；不是从哪个开源仓库复制。边界是制度短、条款少，检索容易比真实文档好；真实场景要处理 PDF/扫描件、版本更新、权限、冲突和脏数据。

## 现场演示顺序（5 分钟）

1. `npm run dev` → 打开 `http://127.0.0.1:8787`；展示侧栏和 9 份制度/30 切片状态。
2. 点“上海出差住宿和餐补标准” → 看 route=`policy_multi`、引用卡片（hotel/meals）、trace_id。
3. 输入 `CLM-1001 能报多少？` → 看 route=`claim_agent`、`getClaim + computeReimbursement`、3776→3686→90。
4. 输入 `CLM-1003 的市内打车为什么不能报？` → 看 158 个人抬头 → 0。
5. 输入提示注入 → `refused=true`、0 引用。
6. 打开 `docs/RESULTS.md` 讲 m03 失败/修复和 n=22 边界。
