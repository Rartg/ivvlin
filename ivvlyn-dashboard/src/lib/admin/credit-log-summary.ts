import {
  estimateClaudeCostInr,
  SMS_COST_PER_MESSAGE_INR,
  WA_COST_PER_MESSAGE_INR,
} from "@/lib/admin/platform-overview";

export type CreditLogLike = {
  log_type?: string | null;
  channel?: string | null;
  tokens_used?: number | null;
  cost_inr?: number | null;
};

export type CreditLogSummary = {
  claudeCalls: number;
  tokens: number;
  claudeCostInr: number;
  waMessages: number;
  waCostInr: number;
  smsMessages: number;
  smsCostInr: number;
  totalCostInr: number;
};

export function emptyCreditLogSummary(): CreditLogSummary {
  return {
    claudeCalls: 0,
    tokens: 0,
    claudeCostInr: 0,
    waMessages: 0,
    waCostInr: 0,
    smsMessages: 0,
    smsCostInr: 0,
    totalCostInr: 0,
  };
}

export function summarizeCreditLogs(logs: CreditLogLike[]): CreditLogSummary {
  const out = emptyCreditLogSummary();
  for (const log of logs) {
    const logType = (log.log_type ?? "").toLowerCase();
    if (logType.includes("claude")) {
      out.claudeCalls += 1;
      const tokens = Number(log.tokens_used ?? 0);
      out.tokens += tokens;
      const stored = Number(log.cost_inr ?? 0);
      out.claudeCostInr += stored > 0 ? stored : estimateClaudeCostInr(tokens);
    }
    if (log.channel === "whatsapp") {
      out.waMessages += 1;
      out.waCostInr += WA_COST_PER_MESSAGE_INR;
    }
    if (log.channel === "sms") {
      out.smsMessages += 1;
      out.smsCostInr += SMS_COST_PER_MESSAGE_INR;
    }
  }
  out.totalCostInr = out.claudeCostInr + out.waCostInr + out.smsCostInr;
  return out;
}
