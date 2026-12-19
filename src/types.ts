export type Route = "direct" | "policy_single" | "policy_multi" | "claim_agent" | "refuse";

export interface PolicyDocument {
  id: string;
  title: string;
  file: string;
}

export interface Chunk {
  id: string;
  docId: string;
  title: string;
  section: string;
  content: string;
  index: number;
}

export interface Citation {
  id: string;
  docId: string;
  title: string;
  section: string;
  quote: string;
  score?: number;
}

export interface RankedChunk {
  chunk: Chunk;
  bm25Score: number;
  denseScore: number;
  rrfScore: number;
  rerankScore?: number;
}

export interface ClaimItemInput {
  type: "train" | "flight" | "hotel" | "meal" | "local_transport" | "other";
  description: string;
  amount: number;
  receipt?: boolean;
  invoiceTitle?: "company" | "personal" | "none";
  nights?: number;
  days?: number;
}

export interface EntertainmentInput {
  purpose: string;
  attendees: number;
  amount: number;
  preApproved: boolean;
  invoiceTitle: "company" | "personal" | "none";
}

export interface ClaimInput {
  id: string;
  employee: { id: string; name: string; department: string };
  purpose: string;
  trip: {
    city: string;
    cityTier: "tier1" | "newtier1" | "other";
    startDate: string;
    endDate: string;
  };
  submittedAt: string;
  status: string;
  preApproved: boolean;
  items: ClaimItemInput[];
  entertainment: EntertainmentInput | null;
}

export interface PolicyRef {
  docId: string;
  section: string;
}

export interface ClaimLineResult {
  type: string;
  description: string;
  claimed: number;
  eligible: number;
  reduction: number;
  notes: string[];
  policyRefs: PolicyRef[];
}

export interface ClaimCalcResult {
  claimId: string;
  employee: string;
  department: string;
  city: string;
  cityTier: string;
  claimed: number;
  eligible: number;
  reduction: number;
  lateDays: number;
  deadlineNote: string;
  status: string;
  items: ClaimLineResult[];
  entertainment: ClaimLineResult | null;
  policyRefs: PolicyRef[];
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface Timings {
  routeMs: number;
  retrievalMs: number;
  rerankMs: number;
  llmMs: number;
  totalMs: number;
}

export interface ModelInfo {
  embedding: string;
  reranker: string;
  llm: string;
  llmMode: "deepseek" | "offline";
  embeddingMode: "local" | "hash";
  rerankerMode: "local" | "heuristic";
}

export interface AnswerResult {
  answer: string;
  route: Route;
  refused: boolean;
  citations: Citation[];
  traceId: string;
  latencyMs: number;
  timings: Timings;
  usage: TokenUsage | null;
  toolsUsed: string[];
  model: ModelInfo;
  degraded: boolean;
  degradedReason?: string;
  notes?: string[];
}

export interface RuntimeOptions {
  embeddingMode: "local" | "hash";
  rerankerMode: "local" | "heuristic";
  llmMode: "auto" | "offline";
  topK: number;
  rerankTopN: number;
  candidateK: number;
  rrfK: number;
  chunkMaxChars: number;
  chunkOverlap: number;
  embeddingModel: string;
  rerankerModel: string;
  hfEndpoint: string;
  cacheDir: string;
  llmModel: string;
  llmBaseUrl: string;
  llmApiKey: string;
}
