import { endOfMonth, startOfMonth } from "date-fns";
import type { SupabaseClient } from "@supabase/supabase-js";
import { clientPlanRevenueINR, type ClientBillingInput } from "@/lib/admin/client-billing";
import { summarizeCreditLogs } from "@/lib/admin/credit-log-summary";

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

export async function fetchTenantUsageSummary(
  supabase: SupabaseClient,
  clientId: string,
  billing: ClientBillingInput,
  month: Date = new Date(),
): Promise<TenantUsageSummary> {
  const monthStart = startOfMonth(month);
  const monthEnd = endOfMonth(month);

  let emailMessages = 0;
  let logs: Array<{ log_type: string | null; channel: string | null; tokens_used: number | null; cost_inr?: number | null }> = [];

  try {
    const { data } = await supabase
      .from("credit_logs")
      .select("log_type, channel, tokens_used, cost_inr")
      .eq("client_id", clientId)
      .gte("created_at", monthStart.toISOString())
      .lte("created_at", monthEnd.toISOString());

    logs = data ?? [];
    for (const log of logs) {
      if (log.channel === "email") emailMessages += 1;
    }
  } catch {
    /* optional table */
  }

  const usage = summarizeCreditLogs(logs);
  const planPriceInr = clientPlanRevenueINR(billing);

  return {
    claudeCalls: usage.claudeCalls,
    tokens: usage.tokens,
    claudeCostInr: usage.claudeCostInr,
    waMessages: usage.waMessages,
    smsMessages: usage.smsMessages,
    emailMessages,
    totalCostInr: usage.totalCostInr,
    planPriceInr,
    marginInr: planPriceInr - usage.totalCostInr,
  };
}
