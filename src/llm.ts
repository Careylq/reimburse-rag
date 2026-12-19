import type { TokenUsage } from "./types";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs?: number;
  maxTokens?: number;
  temperature?: number;
}

export interface LlmResult {
  content: string;
  usage: TokenUsage;
  model: string;
  latencyMs: number;
}

export class LlmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmError";
  }
}

/** Minimal OpenAI-compatible chat completion call (DeepSeek by default). */
export async function chatCompletion(messages: ChatMessage[], opts: LlmOptions): Promise<LlmResult> {
  if (!opts.apiKey.trim()) throw new LlmError("DEEPSEEK_API_KEY is not configured");
  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 60000);
  try {
    const response = await fetch(`${opts.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${opts.apiKey}`,
      },
      body: JSON.stringify({
        model: opts.model,
        messages,
        temperature: opts.temperature ?? 0.1,
        max_tokens: opts.maxTokens ?? 700,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new LlmError(`LLM HTTP ${response.status}: ${body.slice(0, 200)}`);
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = (await response.json()) as any;
    const content = String(data?.choices?.[0]?.message?.content ?? "").trim();
    if (!content) throw new LlmError("LLM returned empty content");
    const usage: TokenUsage = {
      promptTokens: Number(data?.usage?.prompt_tokens ?? 0),
      completionTokens: Number(data?.usage?.completion_tokens ?? 0),
      totalTokens: Number(data?.usage?.total_tokens ?? 0),
    };
    return { content, usage, model: String(data?.model ?? opts.model), latencyMs: Date.now() - started };
  } catch (err) {
    if (err instanceof LlmError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") throw new LlmError("LLM request timed out");
    throw new LlmError(err instanceof Error ? err.message : String(err));
  } finally {
    clearTimeout(timeout);
  }
}
