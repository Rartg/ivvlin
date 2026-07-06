import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { resolveLeadCreditLimit } from "@/lib/dashboard/credit-limit";
import {
  billingAnchorDay,
  billingPeriodEndUtcIso,
  billingPeriodKey,
  billingPeriodKeysBetween,
  billingPeriodLabel,
  billingPeriodMonthLabel,
  billingPeriodStartUtcIso,
  isoInRange,
  istWeekBuckets,
  nextBillingResetLabel,
} from "@/lib/dashboard/billing-cycle";
import {
  istMonthEndUtcIso,
  istMonthKey,
  istMonthKeysBetween,
  istMonthLabel,
  istMonthStartUtcIso,
} from "@/lib/site-visits/ist-time";
import {
  leadDisplayStatus,
  leadHasSiteVisit,
  leadIsVaaniQualified,
  type LeadCreditDisplayStatus,
} from "@/lib/dashboard/lead-credits-history";
import { filterBillableLeads } from "@/lib/leads/broker-form-lead";

export type ReportMetrics = {
  leads: number;
  hot: number;
  warm: number;
  cold: number;
  newLeads: number;
  qualified: number;
  engaged: number;
  siteVisits: number;
  extraBillable: number;
  conversionPct: number;
};

export type MonthlyReportRow = ReportMetrics & {
  periodKey: string;
  label: string;
  isCurrent: boolean;
  creditsLimit: number;
  creditsRemaining: number;
};

export type WeeklyReportRow = ReportMetrics & {
  weekKey: string;
  label: string;
};

export type LeadReportsData = {
  businessName: string;
  planName: string;
  monthlyLimit: number;
  billingAnchorDay: number;
  nextResetLabel: string;
  currentPeriodKey: string;
  currentPeriodLabel: string;
  currentBillingMonthLabel: string;
  monthly: MonthlyReportRow[];
  calendarMonthly: MonthlyReportRow[];
  weekly: WeeklyReportRow[];
};

type RawLead = {
  lead_id: string;
  name: string | null;
  phone: string | null;
  score: number | null;
  stage: string | null;
  status: string | null;
  channel: string | null;
  created_at: string;
  next_follow_up: string | null;
  last_contact_at?: string | null;
  last_reply_at?: string | null;
};

function countMetrics(
  leads: RawLead[],
  siteVisitLeadIds: Set<string>,
  limit: number,
): ReportMetrics {
  let hot = 0;
  let warm = 0;
  let cold = 0;
  let newLeads = 0;
  let qualified = 0;
  let engaged = 0;
  let siteVisits = 0;

  for (const raw of leads) {
    const visitDate = raw.next_follow_up ? raw.next_follow_up.slice(0, 10) : null;
    const booked = leadHasSiteVisit(raw.stage, visitDate, raw.lead_id, siteVisitLeadIds);
    const disp = leadDisplayStatus(raw.status, raw.stage, raw.score);
    if (disp === "hot") hot += 1;
    else if (disp === "warm") warm += 1;
    else if (disp === "cold") cold += 1;
    else newLeads += 1;
    if (leadIsVaaniQualified(raw.stage, raw.score)) qualified += 1;
    if (booked) siteVisits += 1;
    const hasEngagement =
      disp !== "new" ||
      Boolean(raw.last_reply_at) ||
      Boolean(raw.last_contact_at) ||
      (typeof raw.score === "number" && raw.score > 0);
    if (hasEngagement) engaged += 1;
  }

  const total = leads.length;
  const extraBillable = Math.max(total - limit, 0);
  const conversionPct = total > 0 ? Math.round((siteVisits / total) * 1000) / 10 : 0;

  return { leads: total, hot, warm, cold, newLeads, qualified, engaged, siteVisits, extraBillable, conversionPct };
}

function filterLeadsInRange(leads: RawLead[], startIso: string, endIso: string): RawLead[] {
  return leads.filter((l) => isoInRange(l.created_at, startIso, endIso));
}

export async function fetchLeadReports(supabase: SupabaseClient, clientId: string): Promise<LeadReportsData> {
  const now = new Date();
  const db = createServiceRoleClient() ?? supabase;

  const { data: clientRow } = await db
    .from("clients")
    .select("business_name, created_at, billing_cycle_start, lead_credit_limit")
    .eq("id", clientId)
    .maybeSingle();

  const client = clientRow as {
    business_name?: string | null;
    created_at?: string | null;
    billing_cycle_start?: string | null;
    lead_credit_limit?: number | null;
  } | null;

  const anchorDay = billingAnchorDay(client?.billing_cycle_start);
  const monthlyLimit = resolveLeadCreditLimit(client?.lead_credit_limit);
  const historyStart = client?.created_at ?? now.toISOString();
  const billingStart = client?.billing_cycle_start ?? historyStart;
  const currentPeriodKey = billingPeriodKey(now, anchorDay);

  const [{ data: leadRows }, { data: visitRows }] = await Promise.all([
    db
      .from("leads")
      .select(
        "lead_id, name, phone, score, stage, status, channel, created_at, next_follow_up, last_contact_at, last_reply_at, primary_project_name, property_interest, primary_source, sources",
      )
      .eq("client_id", clientId)
      .gte("created_at", historyStart)
      .order("created_at", { ascending: false })
      .limit(10000),
    db.from("site_visits").select("lead_id").eq("client_id", clientId).limit(10000),
  ]);

  const siteVisitLeadIds = new Set<string>();
  for (const v of visitRows ?? []) {
    const id = (v as { lead_id?: string | null }).lead_id;
    if (id) siteVisitLeadIds.add(id);
  }

  const allLeads = filterBillableLeads((leadRows ?? []) as RawLead[]);
  const periodKeys = billingPeriodKeysBetween(billingStart, now, anchorDay);

  const monthly: MonthlyReportRow[] = periodKeys
    .map((periodKey) => {
      const startIso = billingPeriodStartUtcIso(periodKey, anchorDay);
      const endIso = billingPeriodEndUtcIso(periodKey, anchorDay);
      const bucket = filterLeadsInRange(allLeads, startIso, endIso);
      const m = countMetrics(bucket, siteVisitLeadIds, monthlyLimit);
      return {
        periodKey,
        label: billingPeriodLabel(periodKey, anchorDay),
        isCurrent: periodKey === currentPeriodKey,
        creditsLimit: monthlyLimit,
        creditsRemaining: Math.max(monthlyLimit - m.leads, 0),
        ...m,
      };
    })
    .reverse();

  const weekly: WeeklyReportRow[] = istWeekBuckets(8, now).map((w) => {
    const bucket = filterLeadsInRange(allLeads, w.startIso, w.endIso);
    return { weekKey: w.weekKey, label: w.label, ...countMetrics(bucket, siteVisitLeadIds, monthlyLimit) };
  });

  const currentCalendarKey = istMonthKey(now);
  const calendarMonthly: MonthlyReportRow[] = istMonthKeysBetween(historyStart, now)
    .map((monthKey) => {
      const startIso = istMonthStartUtcIso(monthKey);
      const endIso = istMonthEndUtcIso(monthKey);
      const bucket = filterLeadsInRange(allLeads, startIso, endIso);
      const m = countMetrics(bucket, siteVisitLeadIds, monthlyLimit);
      return {
        periodKey: monthKey,
        label: istMonthLabel(monthKey),
        isCurrent: monthKey === currentCalendarKey,
        creditsLimit: monthlyLimit,
        creditsRemaining: Math.max(monthlyLimit - m.leads, 0),
        ...m,
      };
    })
    .reverse();

  return {
    businessName: client?.business_name?.trim() || "Client",
    planName: "Premium Plan",
    monthlyLimit,
    billingAnchorDay: anchorDay,
    nextResetLabel: nextBillingResetLabel(anchorDay, now),
    currentPeriodKey,
    currentPeriodLabel: billingPeriodLabel(currentPeriodKey, anchorDay),
    currentBillingMonthLabel: billingPeriodMonthLabel(currentPeriodKey, anchorDay),
    monthly,
    calendarMonthly,
    weekly,
  };
}

export function reportMetricsToCsvRows(
  rows: Array<{ label: string } & ReportMetrics>,
  kind: "monthly" | "weekly",
): string {
  const header = [
    kind === "monthly" ? "Billing period" : "Week",
    "Leads",
    "Hot",
    "Warm",
    "Cold",
    "New",
    "Engaged",
    "Qualified",
    "Site visits",
    "Conversion %",
    "Extra billable",
  ].join(",");
  const lines = rows.map((r) =>
    [
      `"${r.label.replace(/"/g, '""')}"`,
      r.leads,
      r.hot,
      r.warm,
      r.cold,
      r.newLeads,
      r.engaged,
      r.qualified,
      r.siteVisits,
      r.conversionPct,
      r.extraBillable,
    ].join(","),
  );
  return [header, ...lines].join("\n");
}

export type { LeadCreditDisplayStatus };
