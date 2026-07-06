import type { SupabaseClient } from "@supabase/supabase-js";
import { format } from "date-fns";
import {
  leadDisplayStatus,
  leadHasSiteVisit,
  leadIsVaaniQualified,
} from "@/lib/dashboard/lead-credits-history";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { fetchClientCreditUsage } from "@/lib/dashboard/credit-usage";
import { buildVaaniInsights, pct } from "@/lib/reports/vaani-insights";
import { emptySourceRows, normalizeVaaniSource, SOURCE_LABELS } from "@/lib/reports/vaani-source-label";
import type {
  ProjectRow,
  SourceRow,
  VaaniMonthlyReportPayload,
  VaaniSourceLabel,
} from "@/lib/reports/vaani-monthly-types";
import { filterBillableLeads } from "@/lib/leads/broker-form-lead";
import { istMonthEndUtcIso, istMonthLabel, istMonthStartUtcIso } from "@/lib/site-visits/ist-time";
import { istWeekBuckets } from "@/lib/dashboard/billing-cycle";

const OFFICE_START_MIN = 10 * 60;
const OFFICE_END_MIN = 19 * 60;

type RawLead = {
  id: string;
  lead_id: string;
  name: string | null;
  score: number | null;
  stage: string | null;
  status: string | null;
  channel: string | null;
  primary_source: string | null;
  sources: string | null;
  primary_project_name: string | null;
  property_interest: string | null;
  created_at: string;
  next_follow_up: string | null;
  last_contact_at: string | null;
  last_reply_at: string | null;
  assigned_to: string | null;
  follow_up_step: number | null;
};

function istMinutesOfDay(iso: string): number {
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "numeric",
    hour12: false,
  }).formatToParts(new Date(iso));
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

function istDayKey(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const y = parts.find((p) => p.type === "year")?.value ?? "";
  const mo = parts.find((p) => p.type === "month")?.value ?? "";
  const d = parts.find((p) => p.type === "day")?.value ?? "";
  return `${y}-${mo}-${d}`;
}

function isEngaged(
  disp: ReturnType<typeof leadDisplayStatus>,
  row: RawLead,
): boolean {
  return (
    disp !== "new" ||
    Boolean(row.last_reply_at) ||
    Boolean(row.last_contact_at) ||
    (typeof row.score === "number" && row.score > 0)
  );
}

function projectName(row: RawLead): string {
  const p = row.primary_project_name?.trim() || row.property_interest?.trim();
  return p || "Unspecified";
}

export async function aggregateVaaniReport(
  supabase: SupabaseClient,
  clientId: string,
  period: {
    type: "monthly" | "weekly";
    key: string;
    label: string;
    startIso: string;
    endIso: string;
  },
): Promise<VaaniMonthlyReportPayload> {
  const db = createServiceRoleClient() ?? supabase;
  const { type, key, label, startIso, endIso } = period;
  const generatedAt = format(new Date(), "d MMM yyyy, h:mm a");

  const { data: clientRow } = await db
    .from("clients")
    .select("business_name, lead_credit_limit, billing_cycle_start")
    .eq("id", clientId)
    .maybeSingle();

  const client = clientRow as {
    business_name?: string | null;
    lead_credit_limit?: number | null;
    billing_cycle_start?: string | null;
  } | null;

  const creditUsage = await fetchClientCreditUsage(supabase, clientId);
  const creditsLimit = creditUsage.limit;

  const [{ data: leadRows }, { data: visitRows }] = await Promise.all([
    db
      .from("leads")
      .select(
        "id, lead_id, name, score, stage, status, channel, primary_source, sources, primary_project_name, property_interest, created_at, next_follow_up, last_contact_at, last_reply_at, assigned_to, follow_up_step",
      )
      .eq("client_id", clientId)
      .gte("created_at", startIso)
      .lte("created_at", endIso)
      .limit(10000),
    db.from("site_visits").select("lead_id").eq("client_id", clientId).limit(10000),
  ]);

  const siteVisitLeadIds = new Set<string>();
  for (const v of visitRows ?? []) {
    const id = (v as { lead_id?: string | null }).lead_id;
    if (id) siteVisitLeadIds.add(id);
  }

  const leads = filterBillableLeads((leadRows ?? []) as RawLead[]);
  const empty = leads.length === 0;
  const leadUuids = leads.map((l) => l.id).filter(Boolean);

  let msgRows: unknown[] = [];
  if (leadUuids.length > 0) {
    const { data } = await db
      .from("messages")
      .select("id, direction, sender_type, created_at, lead_id")
      .in("lead_id", leadUuids)
      .gte("created_at", startIso)
      .lte("created_at", endIso)
      .limit(20000);
    msgRows = data ?? [];
  }

  let hot = 0;
  let warm = 0;
  let cold = 0;
  let newLeads = 0;
  let engaged = 0;
  let qualified = 0;
  let siteVisits = 0;
  let officeHourLeads = 0;
  let afterOfficeHourLeads = 0;

  const sourceMap = emptySourceRows();
  const projectMap = new Map<string, ProjectRow>();
  const hourCounts = new Array(24).fill(0) as number[];
  const dailyMap = new Map<string, number>();
  let morning = 0;
  let afternoon = 0;
  let evening = 0;
  let night = 0;

  let assignedToSales = 0;
  let hotPending = 0;
  let qualifiedNotContacted = 0;
  let siteVisitPending = 0;

  for (const row of leads) {
    const visitDate = row.next_follow_up ? row.next_follow_up.slice(0, 10) : null;
    const booked = leadHasSiteVisit(row.stage, visitDate, row.lead_id, siteVisitLeadIds);
    const disp = leadDisplayStatus(row.status, row.stage, row.score);
    const qual = leadIsVaaniQualified(row.stage, row.score);
    const eng = isEngaged(disp, row);

    if (disp === "hot") hot += 1;
    else if (disp === "warm") warm += 1;
    else if (disp === "cold") cold += 1;
    else newLeads += 1;
    if (eng) engaged += 1;
    if (qual) qualified += 1;
    if (booked) siteVisits += 1;

    const mins = istMinutesOfDay(row.created_at);
    if (mins >= OFFICE_START_MIN && mins <= OFFICE_END_MIN) officeHourLeads += 1;
    else afterOfficeHourLeads += 1;

    const hour = Math.floor(mins / 60);
    hourCounts[hour] += 1;

    if (hour >= 6 && hour < 12) morning += 1;
    else if (hour >= 12 && hour < 17) afternoon += 1;
    else if (hour >= 17 && hour < 21) evening += 1;
    else night += 1;

    const dayKey = istDayKey(row.created_at);
    dailyMap.set(dayKey, (dailyMap.get(dayKey) ?? 0) + 1);

    const src = normalizeVaaniSource(row.primary_source, row.sources, row.channel);
    const sr = sourceMap[src];
    sr.leads += 1;
    if (eng) sr.engaged += 1;
    if (qual) sr.qualified += 1;
    if (booked) sr.siteVisits += 1;

    const proj = projectName(row);
    const pr =
      projectMap.get(proj) ??
      ({
        project: proj,
        leads: 0,
        hot: 0,
        warm: 0,
        cold: 0,
        engaged: 0,
        qualified: 0,
        siteVisits: 0,
        conversionPct: 0,
      } satisfies ProjectRow);
    pr.leads += 1;
    if (disp === "hot") pr.hot += 1;
    else if (disp === "warm") pr.warm += 1;
    else if (disp === "cold") pr.cold += 1;
    if (eng) pr.engaged += 1;
    if (qual) pr.qualified += 1;
    if (booked) pr.siteVisits += 1;
    projectMap.set(proj, pr);

    if (row.assigned_to?.trim()) assignedToSales += 1;
    if (disp === "hot" && !row.last_contact_at) hotPending += 1;
    if (qual && !row.assigned_to?.trim()) qualifiedNotContacted += 1;
    if (booked && row.stage !== "site_visit_completed" && row.stage !== "visited") siteVisitPending += 1;
  }

  const total = leads.length;
  const sources: SourceRow[] = SOURCE_LABELS.map((source) => {
    const r = sourceMap[source];
    return { ...r, conversionPct: pct(r.siteVisits, r.leads) };
  }).filter((r) => r.leads > 0);

  const projects = [...projectMap.values()]
    .map((p) => ({ ...p, conversionPct: pct(p.siteVisits, p.leads) }))
    .sort((a, b) => b.leads - a.leads);

  const bestSource =
    sources.length > 0 ? sources.reduce((a, b) => (b.leads > a.leads ? b : a)).source : null;
  const weakestSource =
    sources.length > 1 ? sources.reduce((a, b) => (b.leads < a.leads ? b : a)).source : null;
  const topProject = projects[0]?.project ?? null;
  const leastProject = projects.length > 1 ? projects[projects.length - 1]?.project ?? null : null;

  const hourDistribution = hourCounts
    .map((count, hour) => ({
      hour,
      label: `${hour === 0 ? 12 : hour > 12 ? hour - 12 : hour}${hour < 12 ? "am" : "pm"}`,
      count,
    }))
    .filter((h) => h.count > 0);
  const bestHourEntry = hourDistribution.reduce(
    (best, h) => (h.count > best.count ? h : best),
    { hour: 0, label: "—", count: 0 },
  );

  const dailyTrend = [...dailyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({
      date,
      label: format(new Date(`${date}T12:00:00`), "d MMM"),
      count,
    }));
  const peakDay =
    dailyTrend.length > 0
      ? dailyTrend.reduce((a, b) => (b.count > a.count ? b : a)).label
      : null;
  const lowDay =
    dailyTrend.length > 0
      ? dailyTrend.reduce((a, b) => (b.count < a.count ? b : a)).label
      : null;

  let automatedReplies = 0;
  let followUpsSent = 0;
  const repliedLeadIds = new Set<string>();
  for (const m of msgRows ?? []) {
    const row = m as { direction?: string; sender_type?: string; lead_id?: string };
    if (row.direction === "outbound" && (row.sender_type === "vaani_ai" || row.sender_type === "interakt_bot")) {
      automatedReplies += 1;
    }
    if (row.direction === "outbound") followUpsSent += 1;
    if (row.direction === "inbound" && row.lead_id) repliedLeadIds.add(row.lead_id);
  }

  const creditsUsed = total;
  const creditsLeft = Math.max(creditsLimit - creditsUsed, 0);
  const overbilled = Math.max(creditsUsed - creditsLimit, 0);

  const payload: VaaniMonthlyReportPayload = {
    clientName: client?.business_name?.trim() || "Client",
    planName: creditUsage.planName,
    periodType: type,
    monthKey: key,
    monthLabel: label,
    generatedAt,
    empty,
    summary: {
      totalLeads: total,
      hot,
      warm,
      cold,
      newLeads,
      engaged,
      qualified,
      siteVisits,
      conversionPct: pct(siteVisits, total),
      engagementPct: pct(engaged, total),
      qualificationPct: pct(qualified, total),
      creditsLimit,
      creditsUsed,
      creditsLeft,
      overbilled,
    },
    temperature: { hot, warm, cold, newLeads },
    sources,
    bestSource,
    weakestSource,
    projects,
    topProject,
    leastProject,
    officeHourLeads,
    afterOfficeHourLeads,
    afterOfficeHourPct: pct(afterOfficeHourLeads, total),
    hourDistribution,
    bestHour: bestHourEntry.label,
    timeOfDay: { morning, afternoon, evening, night },
    dailyTrend,
    peakDay,
    lowDay,
    followUp: {
      automatedReplies,
      followUpsSent,
      leadsReplied: repliedLeadIds.size,
      replyRatePct: pct(repliedLeadIds.size, engaged),
      avgFirstResponseMin: null,
      dataAvailable: (msgRows ?? []).length > 0,
    },
    handover: {
      assignedToSales,
      hotPending,
      qualifiedNotContacted,
      siteVisitPending,
    },
    insights: [],
    recommendations: [],
  };

  const { insights, recommendations } = buildVaaniInsights(payload);
  payload.insights = insights;
  payload.recommendations = recommendations;

  return payload;
}

export async function aggregateVaaniMonthlyReport(
  supabase: SupabaseClient,
  clientId: string,
  monthKey: string,
): Promise<VaaniMonthlyReportPayload> {
  return aggregateVaaniReport(supabase, clientId, {
    type: "monthly",
    key: monthKey,
    label: istMonthLabel(monthKey),
    startIso: istMonthStartUtcIso(monthKey),
    endIso: istMonthEndUtcIso(monthKey),
  });
}

export async function aggregateVaaniWeeklyReport(
  supabase: SupabaseClient,
  clientId: string,
  weekKey: string,
): Promise<VaaniMonthlyReportPayload> {
  const buckets = istWeekBuckets(12);
  const bucket = buckets.find((b) => b.weekKey === weekKey) ?? buckets[buckets.length - 1]!;
  return aggregateVaaniReport(supabase, clientId, {
    type: "weekly",
    key: bucket.weekKey,
    label: bucket.label,
    startIso: bucket.startIso,
    endIso: bucket.endIso,
  });
}
