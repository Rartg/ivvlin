import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveLeadCreditLimit } from "@/lib/dashboard/credit-limit";
import { istMonthEndUtcIso, istMonthKey, istMonthStartUtcIso } from "@/lib/site-visits/ist-time";

export type ClientCreditUsage = {
  used: number;
  limit: number;
  planName: string;
  usedThisMonth: number;
  totalLeads: number;
  extraThisMonth: number;
  pctUsed: number;
  alertLevel: "none" | "50" | "80" | "100";
};

export const DEFAULT_LEAD_CREDIT_LIMIT = 200;

function planLabel(plan: string | null | undefined) {
  if (!plan) return "Premium Plan";
  const p = plan.trim();
  if (!p) return "Premium Plan";
  return p.charAt(0).toUpperCase() + p.slice(1);
}

function formatPct(used: number, limit: number): number {
  if (limit <= 0 || used <= 0) return 0;
  const raw = (used / limit) * 100;
  if (raw > 0 && raw < 1) return Math.round(raw * 10) / 10;
  return Math.round(raw);
}

export async function fetchClientCreditUsage(
  supabase: SupabaseClient,
  clientId: string,
): Promise<ClientCreditUsage> {
  const now = new Date();
  const monthKey = istMonthKey(now);
  const monthStartIso = istMonthStartUtcIso(monthKey);
  const monthEndIso = istMonthEndUtcIso(monthKey);

  const { data: clientRow } = await supabase
    .from("clients")
    .select("lead_credit_limit")
    .eq("id", clientId)
    .maybeSingle();

  const client = clientRow as { lead_credit_limit?: number | null } | null;
  const planName = planLabel(null);

  const [{ count: monthCount }, { count: totalCount }] = await Promise.all([
    supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .gte("created_at", monthStartIso)
      .lte("created_at", monthEndIso),
    supabase.from("leads").select("id", { count: "exact", head: true }).eq("client_id", clientId),
  ]);

  const usedThisMonth = monthCount ?? 0;
  const totalLeads = totalCount ?? 0;
  const limit = resolveLeadCreditLimit(client?.lead_credit_limit);
  const extraThisMonth = Math.max(usedThisMonth - limit, 0);
  const used = usedThisMonth;
  const pctUsed = formatPct(usedThisMonth, limit);
  const alertLevel: ClientCreditUsage["alertLevel"] =
    pctUsed >= 100 ? "100" : pctUsed >= 80 ? "80" : pctUsed >= 50 ? "50" : "none";

  return {
    used,
    limit,
    planName,
    usedThisMonth,
    totalLeads,
    extraThisMonth,
    pctUsed,
    alertLevel,
  };
}
