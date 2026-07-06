import { endOfMonth, format, startOfMonth, subDays } from "date-fns";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DashboardStat } from "@/lib/mock-data";
import { sparklineToward } from "@/lib/dashboard/sparkline";
import { resolveLeadCreditLimit } from "@/lib/dashboard/credit-limit";
import { clientPlanRevenueINR } from "@/lib/admin/client-billing";
import { summarizeCreditLogs, type CreditLogLike } from "@/lib/admin/credit-log-summary";
import { filterBillableLeads } from "@/lib/leads/broker-form-lead";

export const CLAUDE_COST_PER_TOKEN_INR = 0.0008;
export const WA_COST_PER_MESSAGE_INR = 0.5;
export const SMS_COST_PER_MESSAGE_INR = 0.2;

/** @deprecated Use clientPlanRevenueINR({ lead_credit_limit }) — default was wrong at ₹29,999. */
export function planPriceINR(plan: string | null | undefined): number {
  if (plan) {
    const p = plan.toLowerCase();
    if (p.includes("starter")) return 19999;
    if (p.includes("growth")) return 39999;
    if (p.includes("enterprise")) return 79999;
  }
  return clientPlanRevenueINR({ lead_credit_limit: 200 });
}

export function estimateClaudeCostInr(tokens: number): number {
  return tokens * CLAUDE_COST_PER_TOKEN_INR;
}

type CreditLogRow = {
  client_id: string | null;
  log_type: string | null;
  channel: string | null;
  tokens_used: number | null;
  cost_inr: number | null;
  created_at: string;
};

type ClientRow = {
  id: string;
  business_name: string | null;
  status: string | null;
  lead_credit_limit: number | null;
  plan_revenue_inr: number | null;
  whatsapp_phone_id: string | null;
  instagram_page_id: string | null;
};

export type ClientCostRow = {
  clientId: string;
  businessName: string;
  status: string;
  plan: string | null;
  leadsToday: number;
  leadsMtd: number;
  leadsTotal: number;
  hotLeads: number;
  messagesToday: number;
  claudeCalls: number;
  tokens: number;
  claudeCostInr: number;
  waMessages: number;
  waCostInr: number;
  smsMessages: number;
  smsCostInr: number;
  totalCostInr: number;
  planPriceInr: number;
  marginInr: number;
  costPerLeadInr: number;
  leadCreditUsed: number;
  leadCreditLimit: number;
  leadCreditPct: number;
  hasWhatsApp: boolean;
  hasInstagram: boolean;
};

export type PlatformTotals = {
  revenueInr: number;
  totalCostInr: number;
  marginInr: number;
  marginPct: number;
  claudeCostInr: number;
  claudeCalls: number;
  tokens: number;
  leadsMtd: number;
  costPerLeadInr: number;
  hotLeads: number;
};

export type PlatformActivity = {
  id: string;
  created_at: string;
  type: string | null;
  channel: string | null;
  direction: string | null;
  clientBusinessName: string | null;
  leadName: string | null;
};

export type PlatformOverview = {
  monthLabel: string;
  stats: DashboardStat[];
  clients: ClientCostRow[];
  totals: PlatformTotals;
  activities: PlatformActivity[];
  claudeSparkline: number[];
};

function emptyUsage(client: ClientRow): Omit<ClientCostRow, "clientId" | "businessName" | "status" | "plan" | "hasWhatsApp" | "hasInstagram"> {
  const planPriceInr = clientPlanRevenueINR(client);
  return {
    leadsToday: 0,
    leadsMtd: 0,
    leadsTotal: 0,
    hotLeads: 0,
    messagesToday: 0,
    claudeCalls: 0,
    tokens: 0,
    claudeCostInr: 0,
    waMessages: 0,
    waCostInr: 0,
    smsMessages: 0,
    smsCostInr: 0,
    totalCostInr: 0,
    planPriceInr,
    marginInr: planPriceInr,
    costPerLeadInr: 0,
    leadCreditUsed: 0,
    leadCreditLimit: resolveLeadCreditLimit(client.lead_credit_limit),
    leadCreditPct: 0,
  };
}

export async function fetchPlatformOverview(supabase: SupabaseClient): Promise<PlatformOverview> {
  const now = new Date();
  const monthStart = startOfMonth(now);
  const monthEnd = endOfMonth(now);
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTomorrow = new Date(startOfToday);
  startOfTomorrow.setDate(startOfTomorrow.getDate() + 1);
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  const claudeTrendStart = subDays(startOfToday, 6);

  const [
    { data: clientRows },
    { data: creditLogs },
    { data: leadsMtdRows },
    { data: leadsTodayRows },
    { data: hotLeadRows },
    { data: messagesTodayRows },
    { count: totalLeadsCount },
    { count: leadsTodayCount },
    { count: leadsYesterdayCount },
    { data: activitiesRaw },
    { count: visitsUpcoming },
    { count: pendingJobs },
  ] = await Promise.all([
    supabase
      .from("clients")
      .select("id, business_name, status, lead_credit_limit, plan_revenue_inr, whatsapp_phone_id, instagram_page_id")
      .order("business_name", { ascending: true }),
    supabase
      .from("credit_logs")
      .select("client_id, log_type, channel, tokens_used, cost_inr, created_at")
      .gte("created_at", monthStart.toISOString())
      .lte("created_at", monthEnd.toISOString()),
    supabase
      .from("leads")
      .select("client_id, primary_project_name, property_interest, primary_source, sources")
      .gte("created_at", monthStart.toISOString())
      .lte("created_at", monthEnd.toISOString()),
    supabase
      .from("leads")
      .select("client_id, primary_project_name, property_interest, primary_source, sources")
      .gte("created_at", startOfToday.toISOString())
      .lt("created_at", startOfTomorrow.toISOString()),
    supabase.from("leads").select("client_id").gte("score", 70),
    supabase
      .from("activities")
      .select("client_id")
      .gte("created_at", startOfToday.toISOString())
      .lt("created_at", startOfTomorrow.toISOString()),
    supabase.from("leads").select("id", { count: "exact", head: true }),
    supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .gte("created_at", startOfToday.toISOString())
      .lt("created_at", startOfTomorrow.toISOString()),
    supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .gte("created_at", startOfYesterday.toISOString())
      .lt("created_at", startOfToday.toISOString()),
    supabase
      .from("activities")
      .select("id, created_at, type, channel, direction, clients(business_name), leads(name)")
      .order("created_at", { ascending: false })
      .limit(15),
    supabase
      .from("site_visits")
      .select("id", { count: "exact", head: true })
      .gte("scheduled_at", now.toISOString())
      .not("status", "eq", "completed")
      .not("status", "eq", "cancelled"),
    supabase
      .from("outbound_message_jobs")
      .select("id", { count: "exact", head: true })
      .eq("state", "pending"),
  ]);

  const clients = (clientRows ?? []) as ClientRow[];
  const clientMap = new Map<string, ClientCostRow>();

  for (const c of clients) {
    const base = emptyUsage(c);
    clientMap.set(c.id, {
      clientId: c.id,
      businessName: c.business_name?.trim() || "Client",
      status: c.status ?? "active",
      plan: null,
      hasWhatsApp: !!c.whatsapp_phone_id,
      hasInstagram: !!c.instagram_page_id,
      ...base,
    });
  }

  const bump = (id: string | null | undefined, fn: (row: ClientCostRow) => void) => {
    if (!id) return;
    const row = clientMap.get(id);
    if (row) fn(row);
  };

  for (const row of filterBillableLeads((leadsMtdRows ?? []) as Array<{ client_id: string | null }>)) {
    bump(row.client_id, (r) => {
      r.leadsMtd += 1;
      r.leadCreditUsed += 1;
    });
  }
  for (const row of filterBillableLeads((leadsTodayRows ?? []) as Array<{ client_id: string | null }>)) {
    bump(row.client_id, (r) => {
      r.leadsToday += 1;
    });
  }
  for (const row of (hotLeadRows ?? []) as Array<{ client_id: string | null }>) {
    bump(row.client_id, (r) => {
      r.hotLeads += 1;
    });
  }
  for (const row of (messagesTodayRows ?? []) as Array<{ client_id: string | null }>) {
    bump(row.client_id, (r) => {
      r.messagesToday += 1;
    });
  }

  const claudeByDay = new Map<string, number>();
  for (let i = 0; i < 7; i++) {
    claudeByDay.set(format(subDays(startOfToday, 6 - i), "yyyy-MM-dd"), 0);
  }

  for (const log of (creditLogs ?? []) as CreditLogRow[]) {
    if (!log.client_id) continue;
    const row = clientMap.get(log.client_id);
    if (!row) continue;

    const summary = summarizeCreditLogs([log as CreditLogLike]);
    row.claudeCalls += summary.claudeCalls;
    row.tokens += summary.tokens;
    row.claudeCostInr += summary.claudeCostInr;
    row.waMessages += summary.waMessages;
    row.waCostInr += summary.waCostInr;
    row.smsMessages += summary.smsMessages;
    row.smsCostInr += summary.smsCostInr;

    if (summary.claudeCalls > 0) {
      const dayKey = format(new Date(log.created_at), "yyyy-MM-dd");
      if (claudeByDay.has(dayKey)) {
        claudeByDay.set(dayKey, (claudeByDay.get(dayKey) ?? 0) + summary.tokens);
      }
    }
  }

  const clientList = Array.from(clientMap.values()).map((row) => {
    row.totalCostInr = row.claudeCostInr + row.waCostInr + row.smsCostInr;
    row.marginInr = row.planPriceInr - row.totalCostInr;
    row.costPerLeadInr = row.leadsMtd > 0 ? row.totalCostInr / row.leadsMtd : 0;
    row.leadCreditPct =
      row.leadCreditLimit > 0 ? Math.min(100, Math.round((row.leadCreditUsed / row.leadCreditLimit) * 100)) : 0;
    return row;
  });

  clientList.sort((a, b) => b.totalCostInr - a.totalCostInr);

  const totals = clientList.reduce<PlatformTotals>(
    (acc, row) => {
      acc.revenueInr += row.planPriceInr;
      acc.totalCostInr += row.totalCostInr;
      acc.claudeCostInr += row.claudeCostInr;
      acc.claudeCalls += row.claudeCalls;
      acc.tokens += row.tokens;
      acc.leadsMtd += row.leadsMtd;
      acc.hotLeads += row.hotLeads;
      return acc;
    },
    {
      revenueInr: 0,
      totalCostInr: 0,
      marginInr: 0,
      marginPct: 0,
      claudeCostInr: 0,
      claudeCalls: 0,
      tokens: 0,
      leadsMtd: 0,
      costPerLeadInr: 0,
      hotLeads: 0,
    },
  );
  totals.marginInr = totals.revenueInr - totals.totalCostInr;
  totals.marginPct = totals.revenueInr > 0 ? Math.round((totals.marginInr / totals.revenueInr) * 10000) / 100 : 0;
  totals.costPerLeadInr = totals.leadsMtd > 0 ? totals.totalCostInr / totals.leadsMtd : 0;

  const t = leadsTodayCount ?? 0;
  const y = leadsYesterdayCount ?? 0;
  const leadDeltaPct = y > 0 ? Math.round(Math.abs(((t - y) / y) * 100)) : t > 0 ? 100 : 0;
  const leadTrendUp = t >= y;
  const leadTrend =
    y <= 0
      ? t > 0
        ? "New leads today"
        : "No new leads yet today"
      : `${leadTrendUp ? "+" : "-"}${leadDeltaPct}% vs yesterday`;

  const claudeSparkline = Array.from(claudeByDay.values());
  const topCostClient = clientList[0];

  const stats: DashboardStat[] = [
    {
      label: "Platform cost (MTD)",
      value: Math.round(totals.totalCostInr),
      suffix: " ₹",
      trend: `Month-to-date · Claude ₹${Math.round(totals.claudeCostInr).toLocaleString("en-IN")} · ${totals.claudeCalls.toLocaleString("en-IN")} calls`,
      trendUp: totals.totalCostInr < totals.revenueInr,
      valueColor: "#f472b6",
      href: "/admin/credits",
      sparkline: sparklineToward(Math.round(totals.totalCostInr)),
      sparkColor: "#f472b6",
    },
    {
      label: "Cost per lead",
      value: Math.round(totals.costPerLeadInr * 100) / 100,
      suffix: " ₹",
      trend: `${totals.leadsMtd.toLocaleString("en-IN")} leads this month`,
      trendUp: totals.costPerLeadInr < 50,
      valueColor: "#38bdf8",
      href: "/admin/credits",
      sparkline: sparklineToward(Math.round(totals.costPerLeadInr * 10)),
      sparkColor: "#38bdf8",
    },
    {
      label: "Estimated margin",
      value: Math.round(totals.marginInr),
      suffix: " ₹",
      trend: `${totals.marginPct}% of ${formatInr(totals.revenueInr, 0)} client revenue`,
      trendUp: totals.marginInr >= 0,
      valueColor: totals.marginInr >= 0 ? "#34d399" : "#f87171",
      href: "/admin/credits",
      sparkline: sparklineToward(Math.max(0, Math.round(totals.marginInr))),
      sparkColor: totals.marginInr >= 0 ? "#34d399" : "#f87171",
    },
    {
      label: "Leads today",
      value: t,
      trend: leadTrend,
      trendUp: leadTrendUp,
      href: "/admin/leads",
      sparkline: sparklineToward(t),
      sparkColor: "#a78bfa",
    },
    {
      label: "Hot leads",
      value: totals.hotLeads,
      trend: "Score ≥ 70 across tenants",
      trendUp: true,
      valueColor: "#FF6B35",
      href: "/admin/leads?bucket=hot",
      sparkline: sparklineToward(totals.hotLeads),
      sparkColor: "#fb923c",
    },
    {
      label: "Upcoming visits",
      value: visitsUpcoming ?? 0,
      trend: (visitsUpcoming ?? 0) > 0 ? "Scheduled site visits" : "No visits scheduled",
      trendUp: (visitsUpcoming ?? 0) > 0,
      href: "/admin/visits",
      sparkline: sparklineToward(visitsUpcoming ?? 0),
      sparkColor: "#c084fc",
    },
    {
      label: "Total leads",
      value: totalLeadsCount ?? 0,
      trend: topCostClient ? `Highest cost: ${topCostClient.businessName}` : "All tenants",
      trendUp: true,
      href: "/admin/leads",
      sparkline: sparklineToward(totalLeadsCount ?? 0),
      sparkColor: "#6ee7b7",
    },
    {
      label: "Queue pending",
      value: pendingJobs ?? 0,
      trend: (pendingJobs ?? 0) > 0 ? "Outbound jobs waiting" : "Queue healthy",
      trendUp: (pendingJobs ?? 0) === 0,
      href: "/admin/webhooks",
      sparkline: sparklineToward(pendingJobs ?? 0),
      sparkColor: pendingJobs ? "#fbbf24" : "#34d399",
    },
  ];

  const activities = ((activitiesRaw ?? []) as unknown as Array<{
    id: string;
    created_at: string;
    type: string | null;
    channel: string | null;
    direction: string | null;
    clients?: { business_name: string | null } | null;
    leads?: { name: string | null } | null;
  }>).map((a) => ({
    id: a.id,
    created_at: a.created_at,
    type: a.type,
    channel: a.channel,
    direction: a.direction,
    clientBusinessName: a.clients?.business_name ?? null,
    leadName: a.leads?.name ?? null,
  }));

  return {
    monthLabel: format(now, "MMMM yyyy"),
    stats,
    clients: clientList,
    totals,
    activities,
    claudeSparkline,
  };
}

export function formatInr(amount: number, decimals = 2): string {
  return `₹${amount.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}
