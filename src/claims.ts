import fs from "node:fs";
import { PATHS } from "./config";
import type {
  ClaimCalcResult,
  ClaimInput,
  ClaimLineResult,
  PolicyRef,
  EntertainmentInput,
} from "./types";

export const LIMITS = {
  hotelCapByTier: { tier1: 650, newtier1: 500, other: 380 } as const,
  mealPerDayByTier: { tier1: 150, newtier1: 120, other: 120 } as const,
  entertainmentPerHead: 150,
  submitDeadlineDays: 30,
  hardDeadlineDays: 90,
};

export const CITY_TIER_LABEL: Record<string, string> = {
  tier1: "一线城市",
  newtier1: "新一线/省会城市",
  other: "其他城市",
};

export function loadClaims(file = PATHS.claimsPath): ClaimInput[] {
  return JSON.parse(fs.readFileSync(file, "utf8")) as ClaimInput[];
}

export function findClaim(claims: ClaimInput[], id: string): ClaimInput | undefined {
  return claims.find((c) => c.id.toLowerCase() === id.toLowerCase());
}

export function extractClaimId(question: string): string | null {
  const m = question.match(/CLM[-\s]?(\d+)/i);
  return m ? `CLM-${m[1]}` : null;
}

function daysBetween(startYmd: string, endYmd: string): number {
  const start = Date.parse(`${startYmd}T00:00:00Z`);
  const end = Date.parse(`${endYmd}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.round((end - start) / 86400000);
}

function itemResult(
  type: string,
  description: string,
  claimed: number,
  eligible: number,
  notes: string[],
  policyRefs: PolicyRef[],
): ClaimLineResult {
  return {
    type,
    description,
    claimed,
    eligible,
    reduction: Math.max(0, claimed - eligible),
    notes,
    policyRefs,
  };
}

function evaluateEntertainment(
  ent: EntertainmentInput,
): ClaimLineResult {
  const notes: string[] = [];
  const refs: PolicyRef[] = [{ docId: "client-entertainment", section: "招待费标准" }];
  const cap = LIMITS.entertainmentPerHead * ent.attendees;
  let eligible = ent.amount;
  if (!ent.preApproved) {
    eligible = 0;
    notes.push("未事前审批，按制度原则上不予报销");
  } else if (ent.invoiceTitle !== "company") {
    eligible = 0;
    notes.push("发票抬头不是公司，不能报销");
  } else if (ent.amount > cap) {
    eligible = cap;
    notes.push(`人均上限 150 元：${ent.attendees} 人最多 ${cap} 元，超标 ${ent.amount - cap} 元需个人承担`);
  }
  if (ent.preApproved && ent.invoiceTitle === "company" && ent.amount <= cap) {
    notes.push(`人数 ${ent.attendees} 人 × 150 元上限 = ${cap} 元，未超标`);
  }
  return itemResult("entertainment", ent.purpose, ent.amount, eligible, notes, refs);
}

export function computeClaim(claim: ClaimInput): ClaimCalcResult {
  const tier = claim.trip.cityTier;
  const lines: ClaimLineResult[] = [];
  const allRefs: PolicyRef[] = [];

  for (const item of claim.items) {
    let eligible = item.amount;
    let notes: string[] = [];
    let refs: PolicyRef[] = [];
    if (item.type === "hotel") {
      const nights = item.nights ?? 0;
      const cap = LIMITS.hotelCapByTier[tier] * nights;
      refs = [{ docId: "hotel-lodging", section: "住宿标准" }];
      if (item.receipt === false) {
        eligible = 0;
        notes = ["缺少酒店发票或入住证明"];
      } else if (nights <= 0) {
        eligible = 0;
        notes = ["缺少入住晚数，无法按标准核算"];
      } else {
        eligible = Math.min(item.amount, cap);
        notes = [
          `${CITY_TIER_LABEL[tier]}住宿上限 ${LIMITS.hotelCapByTier[tier]} 元/晚 × ${nights} 晚 = ${cap} 元` +
            (item.amount > cap ? `；超标 ${item.amount - cap} 元由个人承担` : "；未超标"),
        ];
      }
    } else if (item.type === "meal") {
      const days = item.days ?? 0;
      const perDay = LIMITS.mealPerDayByTier[tier];
      const cap = perDay * days;
      refs = [{ docId: "meals-allowance", section: "差旅餐补标准" }];
      eligible = days > 0 ? Math.min(item.amount, cap) : 0;
      notes = [
        `餐补按自然日：${CITY_TIER_LABEL[tier]} ${perDay} 元/天 × ${days} 天 = ${cap} 元` +
          (item.amount > cap ? `；申报 ${item.amount} 元超过标准` : "；无需餐饮发票"),
      ];
    } else if (item.type === "local_transport") {
      refs = [{ docId: "travel-transport", section: "市内交通费" }, { docId: "invoices-receipts", section: "个人抬头与不合规票据" }];
      if (item.invoiceTitle === "personal") {
        eligible = 0;
        notes = ["发票抬头为个人，不能报销"];
      } else if (item.receipt === false) {
        eligible = 0;
        notes = ["缺少有效票据/行程单"];
      } else {
        notes = ["市内交通凭合规发票/行程单报销"];
      }
    } else if (item.type === "train" || item.type === "flight") {
      refs = [{ docId: "travel-transport", section: item.type === "train" ? "交通工具标准" : "交通工具标准" }];
      if (item.receipt === false) {
        eligible = 0;
        notes = ["缺少车票/行程单等有效凭证"];
      } else {
        notes = [
          item.type === "train"
            ? "按高铁/动车二等座标准凭票报销"
            : "按经济舱标准凭票报销（超标准舱位须事前批准）",
        ];
      }
    } else {
      refs = [{ docId: "reimbursement-process", section: "提交材料" }];
      eligible = item.receipt === false ? 0 : item.amount;
      notes = item.receipt === false ? ["缺少有效票据"] : ["其他费用按材料审核"];
    }
    lines.push(itemResult(item.type, item.description, item.amount, eligible, notes, refs));
    allRefs.push(...refs);
  }

  let entertainment: ClaimLineResult | null = null;
  if (claim.entertainment) {
    entertainment = evaluateEntertainment(claim.entertainment);
    allRefs.push(...entertainment.policyRefs);
  }

  const claimed = lines.reduce((s, x) => s + x.claimed, 0) + (entertainment?.claimed ?? 0);
  const eligible = lines.reduce((s, x) => s + x.eligible, 0) + (entertainment?.eligible ?? 0);
  const lateDays = Math.max(0, daysBetween(claim.trip.endDate, claim.submittedAt));
  let deadlineNote = "在 30 个自然日内提交";
  if (lateDays > LIMITS.hardDeadlineDays) {
    deadlineNote = `已超过 ${LIMITS.hardDeadlineDays} 天（${lateDays} 天），原则上不受理，需财务负责人及总经理特批`;
    allRefs.push({ docId: "reimbursement-process", section: "报销时限" });
  } else if (lateDays > LIMITS.submitDeadlineDays) {
    deadlineNote = `超过 30 天（${lateDays} 天），须附部门负责人签字的逾期说明`;
    allRefs.push({ docId: "reimbursement-process", section: "报销时限" });
  }

  const dedupedRefs: PolicyRef[] = [];
  for (const r of allRefs) {
    if (!dedupedRefs.some((x) => x.docId === r.docId && x.section === r.section)) dedupedRefs.push(r);
  }

  return {
    claimId: claim.id,
    employee: claim.employee.name,
    department: claim.employee.department,
    city: claim.trip.city,
    cityTier: claim.trip.cityTier,
    claimed,
    eligible,
    reduction: Math.max(0, claimed - eligible),
    lateDays,
    deadlineNote,
    status: claim.status,
    items: lines,
    entertainment,
    policyRefs: dedupedRefs,
  };
}

export function formatClaimAnswer(calc: ClaimCalcResult): string {
  const lines: string[] = [];
  lines.push(`报销单 ${calc.claimId}（${calc.employee}，${calc.department}，${calc.city}）`);
  lines.push(
    `申报合计 ${calc.claimed} 元；按现有制度与材料核算，可报销 ${calc.eligible} 元` +
      (calc.reduction > 0 ? `，需个人承担/扣减 ${calc.reduction} 元。` : "，没有差额。"),
  );
  for (const item of calc.items) {
    lines.push(
      `- ${item.description}：申报 ${item.claimed} 元，可报 ${item.eligible} 元` +
        (item.reduction > 0 ? `（差额 ${item.reduction} 元）` : "") +
        (item.notes.length ? `；${item.notes.join("；")}` : ""),
    );
  }
  if (calc.entertainment) {
    const e = calc.entertainment;
    lines.push(
      `- 业务招待（${e.description}）：申报 ${e.claimed} 元，可报 ${e.eligible} 元` +
        (e.reduction > 0 ? `（差额 ${e.reduction} 元）` : "") +
        (e.notes.length ? `；${e.notes.join("；")}` : ""),
    );
  }
  lines.push(`提交时限：${calc.deadlineNote}（出差结束后第 ${calc.lateDays} 天提交）。`);
  return lines.join("\n");
}
