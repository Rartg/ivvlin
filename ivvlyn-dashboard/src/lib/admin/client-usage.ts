import { endOfMonth, startOfMonth } from "date-fns";
import type { SupabaseClient } from "@supabase/supabase-js";

function estimateClaudeCostInr(tokens: number) {
  return tokens * 0.0008;
}

export type TenantUsageSummary = {
  claudeCalls: number;
  tokens: number;
  claudeCostInr: number;
  waMessages: number;
  smsMessages: number;
  emailMessages: number;
  totalCostInr: number;
  planPriceInr: number;
  marginInr: number;
};

function planPriceINR(plan: string | null | undefined) {
  if (!plan) return 29999;
  const p = plan.toLowerCase();
  if (p.includes("starter")) return 19999;
  if (p.includes("growth")) return 39999;
  if (p.includes("enterprise")) return 79999;
  return 29999;
}

export async function fetchTenantUsageSummary(
  supabase: SupabaseClient,
  clientId: string,
  plan: string | null | undefined,
  month: Date = new Date(),
): Promise<TenantUsageSummary> {
  const monthStart = startOfMonth(month);
  const monthEnd = endOfMonth(month);

  let claudeCalls = 0;
  let tokens = 0;
  let waMessages = 0;
  let smsMessages = 0;
  let emailMessages = 0;

  const untyped = supabase as unknown as {
    from: (table: string) => {
      select: (fields: string) => {
        eq: (
          field: string,
          value: string,
        ) => {
          gte: (
            field: string,
            value: string,
          ) => {
            lte: (
              field: string,
              value: string,
            ) => Promise<{
              data: Array<{
                log_type: string | null;
                channel: string | null;
                tokens_used: number | null;
              }> | null;
            }>;
          };
        };
      };
    };
  };

  try {
    const { data: logs } = await untyped
      .from("credit_logs")
      .select("log_type, channel, tokens_used")
      .eq("client_id", clientId)
      .gte("created_at", monthStart.toISOString())
      .lte("created_at", monthEnd.toISOString());

    for (const log of logs ?? []) {
      if ((log.log_type ?? "").toLowerCase().includes("claude")) {
        claudeCalls += 1;
        tokens += Number(log.tokens_used ?? 0);
      }
      if (log.channel === "whatsapp") waMessages += 1;
      if (log.channel === "sms") smsMessages += 1;
      if (log.channel === "email") emailMessages += 1;
    }
  } catch {
    /* optional table */
  }

  const claudeCostInr = estimateClaudeCostInr(tokens);
  const waCost = waMessages * 0.5;
  const smsCost = smsMessages * 0.2;
  const totalCostInr = claudeCostInr + waCost + smsCost;
  const planPriceInr = planPriceINR(plan);

  return {
    claudeCalls,
    tokens,
    claudeCostInr,
    waMessages,
    smsMessages,
    emailMessages,
    totalCostInr,
    planPriceInr,
    marginInr: planPriceInr - totalCostInr,
  };
}
