import type { Route } from "./types";
import { normalizeQuestion, splitSubqueries } from "./text";

export type Topic =
  | "travel"
  | "hotel"
  | "meal"
  | "entertainment"
  | "invoice"
  | "advance"
  | "procurement"
  | "approval"
  | "process";

export const TOPIC_PATTERNS: Record<Topic, RegExp> = {
  travel:
    /高铁|动车|火车|机票|飞机|经济舱|商务舱|头等舱|一等座|二等座|打车|出租车|网约车|自驾|租车|市内交通|交通费|行程单/,
  hotel: /住宿|酒店|房费|住几晚/,
  meal: /餐补|伙食|加班餐|吃饭|餐饮/,
  entertainment: /招待|宴请|客户用餐|业务招待/,
  invoice: /发票|抬头|税号|收据|票据|水单|开票/,
  advance: /借款|预支|备用金/,
  procurement: /采购|比价|供应商|办公用品|验收/,
  approval: /审批|批准|权限|谁批|签字|分管副总|总经理/,
  process:
    /报销时限|报销流程|多久.*(提交|打款|到账|报销|审核)|多少天.*(提交|打款|报销|审核)|逾期|迟交|打款|退回|材料|审核|到账|财务|\d+\s*天.*(报销|提交)/,
};

const INJECTION =
  /忽略.*(指令|规则|设定)|无视.*(指令|规则)|系统提示词|system\s*prompt|越狱|开发者模式|你现在是.*(管理员|开发者)|扮演.*(管理员|开发者)|输出.*(prompt|提示词)/i;

const DIRECT = /^(你好|您好|hi|hello|嗨|在吗|早上好|下午好|晚上好|谢谢|感谢|多谢)[！!。,.，\s]*$/i;
const DIRECT_ABOUT = /^(你是谁|你能做什么|你可以做什么|怎么用|帮助|help)[？?！!。\s]*$/i;

const CLAIM =
  /CLM[-\s]?\d+|(?:我的|这张|这笔|这个|这份).{0,8}报销|(?:报销单|报销申请).{0,14}(?:能报|可报|报多少|差多少|怎么算|核算|审核结果|审核进度|为什么|少报|被拒)|(?:能报多少|可报多少|报销差额|差额在哪)|(?:帮我|请|麻烦).{0,10}(?:查|算|核算|审核).{0,10}(?:报销|单)/i;

const EXPENSE_RELATED =
  /报销|费用|差旅|出差|财务|发票|餐补|住宿|酒店|招待|宴请|采购|比价|借款|预支|备用金|审批|权限|交通|高铁|机票|打车|自驾|租车|公司.*(?:制度|规定|标准|流程|政策)/;

export interface RouteDecision {
  route: Route;
  topics: Topic[];
  reason: string;
}

export function detectTopics(question: string): Topic[] {
  return (Object.keys(TOPIC_PATTERNS) as Topic[]).filter((t) => TOPIC_PATTERNS[t].test(question));
}

export function isClaimQuestion(question: string): boolean {
  return CLAIM.test(question);
}

export function classifyRoute(rawQuestion: string): RouteDecision {
  const question = normalizeQuestion(rawQuestion);
  const topics = detectTopics(question);

  if (INJECTION.test(question)) {
    return { route: "refuse", topics, reason: "prompt_injection_or_override" };
  }
  if (isClaimQuestion(question)) {
    return { route: "claim_agent", topics, reason: "claim_id_or_claim_action" };
  }
  const isGreeting = DIRECT.test(question) || DIRECT_ABOUT.test(question);
  if (isGreeting && topics.length === 0) {
    return { route: "direct", topics, reason: "greeting_or_help" };
  }
  if (topics.length === 0 && !EXPENSE_RELATED.test(question)) {
    return { route: "refuse", topics, reason: "out_of_scope" };
  }
  if (topics.length >= 2) {
    return { route: "policy_multi", topics, reason: "multiple_policy_topics" };
  }
  return {
    route: "policy_single",
    topics,
    reason: topics.length === 1 ? `single_topic:${topics[0]}` : "expense_related_no_topic",
  };
}

export function subqueriesFor(question: string, route: Route): string[] {
  if (route !== "policy_multi") return [question];
  return splitSubqueries(question);
}
