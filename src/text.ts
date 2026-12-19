const STOP_CHARS = new Set(
  "的了是在和与及或就都而也很个这那有吗呢吧啊么为对把被将向从到于以之其可需要应请帮我想问一下".split(""),
);

/** Mixed Chinese/ASCII tokenizer: Latin words + Chinese unigrams/bigrams. */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  const lower = text.toLowerCase();
  for (const m of lower.matchAll(/[a-z0-9]+/g)) out.push(m[0]);
  for (const m of lower.matchAll(/[\u4e00-\u9fff]+/g)) {
    const seg = m[0];
    for (let i = 0; i < seg.length; i++) {
      if (!STOP_CHARS.has(seg[i])) out.push(seg[i]);
      if (i + 1 < seg.length) out.push(seg.slice(i, i + 2));
    }
  }
  return out;
}

export function uniqueTokens(text: string): string[] {
  return [...new Set(tokenize(text))];
}

export function normalizeQuestion(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/** Split a multi-part question on punctuation and common connectors. */
export function splitSubqueries(question: string): string[] {
  const raw = question
    .split(/[，,；;。？?！!\n]+|(?:以及|并且|同时|另外|还有|和|与|及|、)/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  const deduped: string[] = [];
  for (const part of raw) {
    if (!deduped.includes(part)) deduped.push(part);
  }
  return deduped.length > 1 ? deduped.slice(0, 4) : [question];
}

export function ensureCitationMarkers(answer: string, citationCount: number): string {
  if (citationCount <= 0) return answer;
  if (/\[\d+\]/.test(answer)) return answer;
  return `${answer}\n\n参考：[1]${citationCount > 1 ? `（共 ${citationCount} 条引用）` : ""}`;
}
