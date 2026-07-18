import { format, parse } from "date-fns";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { resolveLeadCreditLimit } from "@/lib/dashboard/credit-limit";
import {
  billingAnchorDay,
  billingPeriodKey,
} from "@/lib/dashboard/billing-cycle";
import { resolveLeadUsagePeriod } from "@/lib/dashboard/lead-usage-period";
import { filterCreditEligibleLeads } from "@/lib/leads/broker-form-lead";
import { istMonthKey, istMonthKeysBetween, istMonthLabel, istMonthStartUtcIso } from "@/lib/site-visits/ist-time";

export const MONTHLY_LEAD_CREDIT_LIMIT = 200;

const VISIT_STAGES = new Set([
  "site_visit_booked",
  "site_visit_completed",
  "visit_scheduled",
  "visited",
  "visit_time_collected",
  "visit_day_collected",
  "visit_push",
  "negotiating",
  "closed_won",
]);

const QUALIFIED_STAGES = new Set(["contacted", "qualified", "negotiating"]);

export type LeadCreditDisplayStatus = "hot" | "warm" | "new" | "cold";

export type LeadCreditLeadRow = {
  lead_id: string;
  name: string | null;
  phone: string | null;
  score: number | null;
  stage: string | null;
  status: string | null;
  channel: string | null;
  created_at: string;
  visit_date: string | null;
  site_visit_booked: boolean;
  vaani_qualified: boolean;
  display_status: LeadCreditDisplayStatus;
};

export type LeadCreditMonth = {
  monthKey: string;
  monthLabel: string;
  isCurrentMonth: boolean;
  leadsUsed: number;
  creditsLimit: number;
  creditsRemaining: number;
  unusedCredits: number;
  extraBillable: number;
  qualifiedCount: number;
  hotCount: number;
  siteVisitsFromLeads: number;
  leads: LeadCreditLeadRow[];
};

export type LeadCreditsReport = {
  subscriptionStart: string;
  subscriptionLabel: string;
  planName: string;
  monthlyLimit: number;
  totalLeadsAllTime: number;
  totalQualifiedAllTime: number;
  totalHotAllTime: number;
  totalSiteVisitsAllTime: number;
  billingPeriod: LeadCreditMonth;
  months: LeadCreditMonth[];
};

function planLabel(plan: string | null | undefined) {
  if (!plan?.trim()) return "Premium Plan";
  const p = plan.trim();
  return p.charAt(0).toUpperCase() + p.slice(1);
}

export function leadHasSiteVisit(
  stage: string | null,
  visitDate: string | null,
  leadId: string,
  siteVisitLeadIds: Set<string>,
): boolean {
  if (stage && VISIT_STAGES.has(stage)) return true;
  if (visitDate) return true;
  return siteVisitLeadIds.has(leadId);
}

/** Option C: score ≥ 50 or progressed stage (contacted / qualified / negotiating). */
export function leadIsVaaniQualified(
  stage: string | null,
  score: number | null,
): boolean {
  const stageLower = String(stage ?? "").toLowerCase();
  if (QUALIFIED_STAGES.has(stageLower)) return true;
  const s = typeof score === "number" ? score : 0;
  return s >= 50;
}

export function leadDisplayStatus(
  status: string | null,
  stage: string | null,
  score: number | null,
): LeadCreditDisplayStatus {
  const st = String(status ?? "").toLowerCase();
  if (st === "hot" || st === "warm" || st === "cold" || st === "new") {
    return st as LeadCreditDisplayStatus;
  }
  const stageLower = String(stage ?? "").toLowerCase();
  const s = typeof score === "number" ? score : 0;
  if (stageLower === "new" || stageLower === "contacted" || !stageLower) {
    if (s < 50) return "new";
  }
  if (s >= 70) return "hot";
  if (s >= 50) return "warm";
  if (s > 0) return "cold";
  return "new";
}

function leadIsHot(status: string | null, score: number | null): boolean {
  const st = String(status ?? "").toLowerCase();
  if (st === "hot") return true;
  return typeof score === "number" && score >= 70;
}

const CREDIT_LEAD_SELECT =
  "id, lead_id, name, phone, score, stage, status, channel, created_at, next_follow_up, primary_project_name, property_interest, primary_source, sources";

async function fetchAllCreditLeadRows(
  db: SupabaseClient,
  clientId: string,
  subscriptionStartIso: string,
) {
  const pageSize = 1000;
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await db
      .from("leads")
      .select(CREDIT_LEAD_SELECT)
      .eq("client_id", clientId)
      .gte("created_at", subscriptionStartIso)
      .order("created_at", { ascending: false })
      .order("lead_id", { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const page = (data ?? []) as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

export async function fetchLeadCreditsReport(
  supabase: SupabaseClient,
  clientId: string,
): Promise<LeadCreditsReport> {
  const now = new Date();
  const db = createServiceRoleClient() ?? supabase;

  const { data: clientRow } = await db
    .from("clients")
    .select("created_at, billing_cycle_start, lead_credit_limit")
    .eq("id", clientId)
    .maybeSingle();

  const client = clientRow as {
    created_at?: string | null;
    billing_cycle_start?: string | null;
    lead_credit_limit?: number | null;
  } | null;

  const anchorDay = billingAnchorDay(client?.billing_cycle_start);
  const historyStartRaw = client?.created_at ?? now.toISOString();
  const subscriptionStartIso = istMonthStartUtcIso(istMonthKey(historyStartRaw));
  const monthlyLimit = resolveLeadCreditLimit(client?.lead_credit_limit);
  const planName = "Premium Plan";

  const [leadRows, { data: visitRows }] = await Promise.all([
    fetchAllCreditLeadRows(db, clientId, subscriptionStartIso),
    db.from("site_visits").select("lead_id").eq("client_id", clientId).limit(10000),
  ]);

  const siteVisitLeadIds = new Set<string>();
  for (const v of visitRows ?? []) {
    const id = (v as { lead_id?: string | null }).lead_id;
    if (id) siteVisitLeadIds.add(id);
  }

  type RawLead = {
    id: string;
    lead_id: string;
    name: string | null;
    phone: string | null;
    score: number | null;
    stage: string | null;
    status: string | null;
    channel: string | null;
    created_at: string;
    next_follow_up: string | null;
  };

  const leadsByMonth = new Map<string, LeadCreditLeadRow[]>();
  let totalSiteVisitsAllTime = 0;
  let totalQualifiedAllTime = 0;
  let totalHotAllTime = 0;

  const billableLeads = await filterCreditEligibleLeads(db, (leadRows ?? []) as RawLead[]);

  for (const raw of billableLeads) {
    const visitDate = raw.next_follow_up ? raw.next_follow_up.slice(0, 10) : null;
    const booked = leadHasSiteVisit(raw.stage, visitDate, raw.lead_id, siteVisitLeadIds);
    const qualified = leadIsVaaniQualified(raw.stage, raw.score);
    const hot = leadIsHot(raw.status, raw.score);
    if (booked) totalSiteVisitsAllTime += 1;
    if (qualified) totalQualifiedAllTime += 1;
    if (hot) totalHotAllTime += 1;

    const row: LeadCreditLeadRow = {
      lead_id: raw.lead_id,
      name: raw.name,
      phone: raw.phone,
      score: raw.score,
      stage: raw.stage,
      status: raw.status,
      channel: raw.channel,
      created_at: raw.created_at,
      visit_date: visitDate,
      site_visit_booked: booked,
      vaani_qualified: qualified,
      display_status: leadDisplayStatus(raw.status, raw.stage, raw.score),
    };

    const calKey = istMonthKey(raw.created_at);
    const calBucket = leadsByMonth.get(calKey) ?? [];
    calBucket.push(row);
    leadsByMonth.set(calKey, calBucket);

  }

  const currentCalendarKey = istMonthKey(now);
  const calendarKeys = new Set(istMonthKeysBetween(historyStartRaw, now));
  for (const key of leadsByMonth.keys()) calendarKeys.add(key);

  function buildMonthBucket(
    monthKey: string,
    leads: LeadCreditLeadRow[],
    isCurrentMonth: boolean,
    label: string,
    creditsLimit: number,
  ): LeadCreditMonth {
    const sorted = [...leads].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
    const leadsUsed = sorted.length;
    const creditsRemaining = Math.max(creditsLimit - leadsUsed, 0);
    return {
      monthKey,
      monthLabel: label,
      isCurrentMonth,
      leadsUsed,
      creditsLimit,
      creditsRemaining,
      unusedCredits: creditsRemaining,
      extraBillable: Math.max(leadsUsed - creditsLimit, 0),
      qualifiedCount: sorted.filter((l) => l.vaani_qualified).length,
      hotCount: sorted.filter((l) => l.display_status === "hot").length,
      siteVisitsFromLeads: sorted.filter((l) => l.site_visit_booked).length,
      leads: sorted,
    };
  }

  const months: LeadCreditMonth[] = [...calendarKeys]
    .map((monthKey) =>
      buildMonthBucket(
        monthKey,
        leadsByMonth.get(monthKey) ?? [],
        monthKey === currentCalendarKey,
        istMonthLabel(monthKey),
        monthlyLimit,
      ),
    )
    .sort((a, b) => new Date(istMonthStartUtcIso(b.monthKey)).getTime() - new Date(istMonthStartUtcIso(a.monthKey)).getTime());

  const usagePeriod = resolveLeadUsagePeriod(now);
  const currentBillingKey = billingPeriodKey(now, anchorDay);
  const billingLeads = billableLeads
    .filter((lead) => {
      const at = new Date(lead.created_at).getTime();
      return at >= new Date(usagePeriod.startIso).getTime() && at <= new Date(usagePeriod.includedEndIso).getTime();
    })
    .map((raw) => {
      const visitDate = raw.next_follow_up ? raw.next_follow_up.slice(0, 10) : null;
      return { lead_id: raw.lead_id, name: raw.name, phone: raw.phone, score: raw.score, stage: raw.stage, status: raw.status,
        channel: raw.channel, created_at: raw.created_at, visit_date: visitDate,
        site_visit_booked: leadHasSiteVisit(raw.stage, visitDate, raw.lead_id, siteVisitLeadIds),
        vaani_qualified: leadIsVaaniQualified(raw.stage, raw.score), display_status: leadDisplayStatus(raw.status, raw.stage, raw.score) };
    });
  const billingPeriod = buildMonthBucket(
    currentBillingKey,
    billingLeads,
    true,
    usagePeriod.label,
    monthlyLimit,
  );

  const subscriptionLabelDate = new Date(subscriptionStartIso);

  return {
    subscriptionStart: subscriptionStartIso,
    subscriptionLabel: format(subscriptionLabelDate, "d MMM yyyy"),
    planName,
    monthlyLimit,
    totalLeadsAllTime: billableLeads.length,
    totalQualifiedAllTime,
    totalHotAllTime,
    totalSiteVisitsAllTime,
    billingPeriod,
    months,
  };
}

export function parseMonthKey(raw: string | undefined, fallback: string): string {
  if (raw && /^\d{4}-\d{2}$/.test(raw)) {
    parse(`${raw}-01`, "yyyy-MM-dd", new Date());
    return raw;
  }
  return fallback;
}
