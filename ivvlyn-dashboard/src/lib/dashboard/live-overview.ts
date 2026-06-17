import { addDays, format } from "date-fns";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActivityItem, DashboardStat } from "@/lib/mock-data";
import type { LeadItem, LeadSourceItem, VisitItem } from "@/lib/mock-data";
import { sparklineToward } from "@/lib/dashboard/sparkline";
import { acquisitionPlatformLabel } from "@/lib/analytics/chart-enrichment";
import { formatWhatsAppMessageTime } from "@/lib/format/whatsapp-message-time";
import { leadInitials } from "@/lib/format/lead-initials";
import { leadNeedsReply } from "@/lib/inbox/lead-filters";
import { conversationBody, conversationTimeIso, type ConversationRowInput } from "@/lib/conversations/thread-map";
import { CONVERSATIONS_LIST_SELECT } from "@/lib/conversations/conversations-select";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { pipelineFromLeads as buildPipelineFromLeads } from "@/lib/dashboard/pipeline-buckets";
import { computeLeadAggregateCounts, fetchAllLeadMetricsRows } from "@/lib/leads/lead-metrics";
import { leadIsSiteVisitBucket } from "@/lib/dashboard/pipeline-buckets";
import { buildInferredSiteVisits } from "@/lib/site-visits/infer-pending-visits";
import { temperatureFromScore } from "@/lib/leads/temperature";
import { resolveInboxActivityTimestamp } from "@/lib/inbox/inbox-surface-message";

export type PipelineStage = {
  stage: string;
  count: number;
  isActive: boolean;
};

export type AIActivitySummary = {
  conversations: { value: number; trend: string };
  messages: { value: number; trend: string };
  reminders: { value: number; trend: string };
  noShowFollowups: { value: number; trend: string };
};

/** Columns verified against live `public.leads` — invalid names break the whole dashboard query. */
const DASHBOARD_LEADS_SELECT =
  "id, lead_id, name, phone, email, score, status, stage, primary_source, sources, message, last_reply_at, last_customer_message_at, last_agent_response_at, created_at, inbox_status, property_interest, primary_project_name, next_follow_up, bhk_preference, location_preference, budget, follow_up_step" as const;

export type BriefingItem = {
  icon: "Moon" | "Calendar" | "RefreshCw" | "PhoneCall" | "Bot";
  text: string;
  details: string[];
  href?: string;
};

export type CrmSyncSummary = {
  connected: boolean;
  leadsCreated: number;
  leadsUpdated: number;
  activitiesLogged: number;
  errors: number;
  lastSync: string;
  nextSync: string;
};

export type LiveDashboardOverview = {
  stats: DashboardStat[];
  pipeline: PipelineStage[];
  conversionRate: number;
  conversionTrend: string;
  leads: LeadItem[];
  siteVisits: VisitItem[];
  leadSources: LeadSourceItem[];
  aiActivity: AIActivitySummary;
  activities: ActivityItem[];
  briefingItems: BriefingItem[];
  crmSync: CrmSyncSummary;
  inboxUnread: number;
  totalLeads: number;
};

function leadSourceLabel(row: { primary_source?: string | null; sources?: string | null }) {
  return acquisitionPlatformLabel(row.primary_source || row.sources || null, row.sources || null);
}

/** Supabase embed may return `leads` as object or array depending on relationship shape. */
type VisitLeadEmbed = {
  name?: string | null;
  property_interest?: string | null;
  primary_project_name?: string | null;
  ad_project?: string | null;
};

function visitLeadEmbed(leads: unknown): VisitLeadEmbed | null {
  if (!leads) return null;
  if (Array.isArray(leads)) {
    const first = leads[0];
    return typeof first === "object" && first !== null ? (first as VisitLeadEmbed) : null;
  }
  if (typeof leads === "object" && leads !== null) return leads as VisitLeadEmbed;
  return null;
}

function visitLeadName(leads: unknown): string {
  const row = visitLeadEmbed(leads);
  return row?.name?.trim() || "Lead";
}

function visitLeadProject(leads: unknown): string | null {
  const row = visitLeadEmbed(leads);
  return (
    row?.primary_project_name?.trim() ||
    row?.property_interest?.trim() ||
    row?.ad_project?.trim() ||
    null
  );
}

function buildBriefingItems(input: {
  leadsToday: number;
  visitsToday: number;
  hotLeads: number;
  inboxUnread: number;
  messagesToday: number;
  leadsTodayRows: Array<{ name?: string | null; lead_id: string; primary_source?: string | null; sources?: string | null }>;
  visitsTodayRows: Array<{ leadName: string; project: string; time: string }>;
  hotLeadRows: Array<{ name?: string | null; lead_id: string; score?: number | null }>;
  awaitingReplyRows: Array<{ name?: string | null; lead_id: string }>;
}): BriefingItem[] {
  const {
    leadsToday,
    visitsToday,
    hotLeads,
    inboxUnread,
    messagesToday,
    leadsTodayRows,
    visitsTodayRows,
    hotLeadRows,
    awaitingReplyRows,
  } = input;

  const leadTodayDetails =
    leadsTodayRows.length > 0
      ? leadsTodayRows.slice(0, 8).map((l) => {
          const src = leadSourceLabel(l);
          return `${l.name?.trim() || l.lead_id}${src ? ` · ${src}` : ""}`;
        })
      : ["No new leads captured yet today."];

  const visitDetails =
    visitsTodayRows.length > 0
      ? visitsTodayRows.slice(0, 8).map((v) => `${v.time} — ${v.leadName} · ${v.project}`)
      : ["No site visits on today's calendar."];

  const hotDetails =
    hotLeadRows.length > 0
      ? hotLeadRows.slice(0, 8).map((l) => {
          const s = typeof l.score === "number" ? l.score : 0;
          return `${l.name?.trim() || l.lead_id}${s ? ` · score ${s}` : ""}`;
        })
      : ["No hot leads right now (score ≥ 70)."];

  const inboxDetails =
    awaitingReplyRows.length > 0
      ? awaitingReplyRows.slice(0, 8).map((l) => l.name?.trim() || l.lead_id)
      : ["All conversations are up to date."];

  return [
    {
      icon: "Moon",
      text:
        leadsToday > 0
          ? `${leadsToday} new lead${leadsToday === 1 ? "" : "s"} captured today`
          : "No new leads yet today",
      details: leadTodayDetails,
      href: "/dashboard/leads?filter=today",
    },
    {
      icon: "Calendar",
      text:
        visitsToday > 0
          ? `${visitsToday} site visit${visitsToday === 1 ? "" : "s"} scheduled today`
          : "No site visits scheduled today",
      details: visitDetails,
      href: "/dashboard/visits",
    },
    {
      icon: "Bot",
      text: `${messagesToday} WhatsApp message${messagesToday === 1 ? "" : "s"} sent today`,
      details: [
        `${messagesToday} outbound WhatsApp message${messagesToday === 1 ? "" : "s"} logged today.`,
        "Includes Vaani AI replies and automated follow-ups.",
      ],
      href: "/dashboard/conversations",
    },
    {
      icon: "PhoneCall",
      text: `${hotLeads} hot lead${hotLeads === 1 ? "" : "s"} in your pipeline`,
      details: hotDetails,
      href: "/dashboard/leads?bucket=hot",
    },
    {
      icon: "RefreshCw",
      text:
        inboxUnread > 0
          ? `${inboxUnread} conversation${inboxUnread === 1 ? "" : "s"} awaiting reply`
          : "Inbox is up to date",
      details: inboxDetails,
      href: "/dashboard/conversations?filter=open",
    },
  ];
}

function initials(name: string) {
  return leadInitials(name);
}

/** Display label for Live Inbox — cold ≤25, warm 26–69, hot ≥70. */
export function resolveLeadDisplayStatus(
  _status: string | null,
  _stage: string | null,
  score: number | null,
): LeadItem["status"] {
  const s = typeof score === "number" ? score : 0;
  if (s <= 0) return "new";
  return temperatureFromScore(s);
}

function trendPct(today: number, yesterday: number): string {
  if (yesterday <= 0) return today > 0 ? "+100%" : "0%";
  const pct = Math.round(((today - yesterday) / yesterday) * 100);
  return `${pct >= 0 ? "+" : ""}${pct}%`;
}

function mapActivityType(type: string | null, content: string | null): ActivityItem["type"] {
  const t = String(type ?? "").toLowerCase();
  const c = String(content ?? "").toLowerCase();
  if (t.includes("visit") || c.includes("visit")) return "visit";
  if (t.includes("crm") || t.includes("sync") || c.includes("crm") || c.includes("sync")) return "crm";
  if (t.includes("mode") || t.includes("human") || t.includes("takeover")) return "human";
  if (t.includes("hot") || t.includes("score")) return "hot";
  return "lead";
}

function visitStatusLabel(st: string | null, scheduledAt: string): VisitItem["status"] {
  const s = String(st ?? "scheduled").toLowerCase();
  if (s === "confirmed" || s === "completed") return "confirmed";
  if (s === "no_show" || s === "cancelled") return "reminder";
  const diffMs = new Date(scheduledAt).getTime() - Date.now();
  if (diffMs > 0 && diffMs <= 2 * 60 * 60 * 1000) return "due";
  return "confirmed";
}

type PreviewHit = { preview: string; at: string };

type TimelineEvent = {
  leadId: string;
  preview: string;
  at: string;
  direction: string;
};

function inboxPreviewText(body: string): string {
  const t = body.trim();
  if (!t) return "Message";
  if (t.includes("ivvlyn-media://") || t.includes("![") || t.startsWith("[")) return "📎 Media";
  return t.slice(0, 120);
}

function upsertLatestPreview(map: Map<string, PreviewHit>, leadId: string, preview: string, at: string) {
  if (!leadId || !at) return;
  const text = inboxPreviewText(preview);
  const ex = map.get(leadId);
  if (!ex || new Date(at).getTime() > new Date(ex.at).getTime()) {
    map.set(leadId, { preview: text, at });
  }
}

function buildRecentFromTimeline(
  events: TimelineEvent[],
  leadNameById: Map<string, string>,
  limit = 6,
): ActivityItem[] {
  const seen = new Set<string>();
  const sorted = [...events].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  const out: ActivityItem[] = [];
  for (const e of sorted) {
    const key = `${e.leadId}|${e.at}|${e.preview.slice(0, 40)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: `timeline-${e.leadId}-${out.length}-${e.at}`,
      time: formatWhatsAppMessageTime(e.at),
      type: "lead" as const,
      description:
        e.direction === "outbound"
          ? `Vaani: ${e.preview}`.slice(0, 80)
          : e.preview.slice(0, 80),
      entity: leadNameById.get(e.leadId) ?? "Lead",
    });
    if (out.length >= limit) break;
  }
  return out;
}

export async function fetchInboxUnreadCount(supabase: SupabaseClient, clientId: string) {
  const { data: rows } = await supabase
    .from("leads")
    .select("last_customer_message_at, last_agent_response_at, inbox_status")
    .eq("client_id", clientId)
    .limit(2000);

  let count = 0;
  for (const r of rows ?? []) {
    const row = r as {
      last_customer_message_at: string | null;
      last_agent_response_at: string | null;
      inbox_status: string | null;
    };
    if (leadNeedsReply(row) || row.inbox_status === "open") count += 1;
  }
  return count;
}

export async function fetchLiveDashboardOverview(
  supabase: SupabaseClient,
  clientId: string,
): Promise<LiveDashboardOverview> {
  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTomorrow = new Date(startOfToday);
  startOfTomorrow.setDate(startOfTomorrow.getDate() + 1);
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  const since30d = addDays(now, -30);
  since30d.setHours(0, 0, 0, 0);

  const db = createServiceRoleClient() ?? supabase;

  const [
    { count: totalLeads },
    { count: leadsToday },
    { count: leadsYesterday },
    { count: visitsUpcoming },
    { data: leadRows },
    { data: siteVisitLeadRows },
    metricsRows,
    { data: visitRowsUpcoming },
    { data: visitRowsToday },
    { data: convRows },
    { data: convRowsYesterday },
    { data: activityRows },
  ] = await Promise.all([
    supabase.from("leads").select("id", { count: "exact", head: true }).eq("client_id", clientId),
    supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .gte("created_at", startOfToday.toISOString())
      .lt("created_at", startOfTomorrow.toISOString()),
    supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .gte("created_at", startOfYesterday.toISOString())
      .lt("created_at", startOfToday.toISOString()),
    supabase
      .from("site_visits")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .gte("scheduled_at", now.toISOString())
      .not("status", "eq", "completed")
      .not("status", "eq", "cancelled"),
    db
      .from("leads")
      .select(DASHBOARD_LEADS_SELECT)
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .limit(250),
    db.from("site_visits").select("lead_id").eq("client_id", clientId).limit(5000),
    fetchAllLeadMetricsRows(db, clientId),
    db
      .from("site_visits")
      .select("id, scheduled_at, status, project_name, lead_id, leads(name, property_interest, primary_project_name, ad_project)")
      .eq("client_id", clientId)
      .gte("scheduled_at", now.toISOString())
      .not("status", "eq", "completed")
      .not("status", "eq", "cancelled")
      .order("scheduled_at", { ascending: true })
      .limit(20),
    db
      .from("site_visits")
      .select("id, scheduled_at, status, project_name, lead_id, leads(name, property_interest, primary_project_name, ad_project)")
      .eq("client_id", clientId)
      .gte("scheduled_at", startOfToday.toISOString())
      .lt("scheduled_at", startOfTomorrow.toISOString())
      .not("status", "eq", "cancelled")
      .order("scheduled_at", { ascending: true })
      .limit(20),
    db
      .from("conversations")
      .select(CONVERSATIONS_LIST_SELECT)
      .eq("client_id", clientId)
      .order("timestamp", { ascending: false, nullsFirst: false })
      .limit(120),
    db
      .from("conversations")
      .select("lead_id, direction, metadata, timestamp")
      .eq("client_id", clientId)
      .gte("timestamp", startOfYesterday.toISOString())
      .lt("timestamp", startOfToday.toISOString())
      .limit(2000),
    supabase
      .from("activities")
      .select("id, type, content, created_at, timestamp, lead_id")
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const latestConvByLead = new Map<string, PreviewHit>();
  const timelineEvents: TimelineEvent[] = [];

  for (const c of convRows ?? []) {
    const row = c as ConversationRowInput & { lead_id: string | null };
    if (!row.lead_id) continue;
    const at = conversationTimeIso(row);
    const preview = conversationBody(row);
    upsertLatestPreview(latestConvByLead, row.lead_id, preview, at);
    timelineEvents.push({
      leadId: row.lead_id,
      preview: inboxPreviewText(preview),
      at,
      direction: String(row.direction ?? "inbound"),
    });
  }

  type LeadRow = {
    id: string;
    lead_id: string;
    name: string | null;
    phone: string | null;
    email: string | null;
    score: number | null;
    status: string | null;
    stage: string | null;
    primary_source: string | null;
    sources: string | null;
    message: string | null;
    last_reply_at: string | null;
    last_customer_message_at: string | null;
    last_agent_response_at: string | null;
    created_at: string;
    inbox_status: string | null;
    property_interest: string | null;
    next_follow_up: string | null;
    bhk_preference: string | null;
    location_preference: string | null;
    budget: string | null;
    follow_up_step: number | null;
  };

  const rowsRaw = (leadRows ?? []) as LeadRow[];
  const rows = rowsRaw;

  const siteVisitLeadIds = new Set<string>();
  for (const v of siteVisitLeadRows ?? []) {
    const id = (v as { lead_id?: string | null }).lead_id;
    if (id) siteVisitLeadIds.add(id);
  }
  for (const l of rows) {
    if (leadIsSiteVisitBucket(l.lead_id, l.stage, l.status, siteVisitLeadIds)) {
      siteVisitLeadIds.add(l.lead_id);
    }
  }

  const aggregateCounts = computeLeadAggregateCounts(metricsRows, siteVisitLeadIds);
  const hotLeads = aggregateCounts.hot;
  const pipelineScoredRows = metricsRows;

  const uuidToLeadId = new Map<string, string>();
  for (const l of rows) {
    if (l.id && l.lead_id) uuidToLeadId.set(l.id, l.lead_id);
  }

  const svc = createServiceRoleClient() ?? db;
  let messagesToday = 0;
  let messagesYesterday = 0;
  const conversationLeadsToday = new Set<string>();
  const conversationLeadsYesterday = new Set<string>();

  if (uuidToLeadId.size) {
    const leadUuids = [...uuidToLeadId.keys()];
    const [{ data: msgData }, { data: msgToday }, { data: msgYesterday }] = await Promise.all([
      svc
        .from("messages")
        .select("lead_id, message_body, created_at, direction")
        .in("lead_id", leadUuids)
        .order("created_at", { ascending: false })
        .limit(1200),
      svc
        .from("messages")
        .select("lead_id, created_at")
        .in("lead_id", leadUuids)
        .gte("created_at", startOfToday.toISOString())
        .lt("created_at", startOfTomorrow.toISOString()),
      svc
        .from("messages")
        .select("lead_id, created_at")
        .in("lead_id", leadUuids)
        .gte("created_at", startOfYesterday.toISOString())
        .lt("created_at", startOfToday.toISOString()),
    ]);

    for (const m of msgToday ?? []) {
      const canon = uuidToLeadId.get(String((m as { lead_id: string }).lead_id || ""));
      if (canon) conversationLeadsToday.add(canon);
    }
    for (const m of msgYesterday ?? []) {
      const canon = uuidToLeadId.get(String((m as { lead_id: string }).lead_id || ""));
      if (canon) conversationLeadsYesterday.add(canon);
    }

    for (const m of msgData ?? []) {
      const row = m as {
        lead_id: string;
        message_body: string | null;
        created_at: string | null;
        direction: string | null;
      };
      const canon = uuidToLeadId.get(String(row.lead_id || ""));
      if (!canon) continue;
      const at = row.created_at || "";
      if (!at) continue;
      const atMs = new Date(at).getTime();
      const dir = String(row.direction ?? "inbound").toLowerCase();
      if (dir === "outbound" || dir === "out") {
        if (atMs >= startOfToday.getTime() && atMs < startOfTomorrow.getTime()) messagesToday += 1;
        if (atMs >= startOfYesterday.getTime() && atMs < startOfToday.getTime()) messagesYesterday += 1;
      }
      const preview = (row.message_body || "").trim();
      upsertLatestPreview(latestConvByLead, canon, preview, at);
      timelineEvents.push({
        leadId: canon,
        preview: inboxPreviewText(preview),
        at,
        direction: String(row.direction ?? "inbound"),
      });
    }
  }

  const rowsWithActivity = rows
    .map((l) => {
      const conv = latestConvByLead.get(l.lead_id);
      const preview = conv?.preview || inboxPreviewText(l.message || "New inquiry");
      const lastActiveAt = resolveInboxActivityTimestamp(
        l.created_at,
        preview,
        conv?.at || l.last_customer_message_at || l.last_reply_at || l.last_agent_response_at,
      );
      return {
        ...l,
        lastActiveAt,
        preview,
      };
    })
    .sort((a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime());

  const pipelineRows = pipelineScoredRows.filter(
    (l) => l.created_at && new Date(l.created_at) >= since30d,
  );
  const pipelineInput = pipelineRows.length ? pipelineRows : pipelineScoredRows;
  const { pipeline: rawPipeline, siteVisitCount } = buildPipelineFromLeads(pipelineInput, siteVisitLeadIds);
  const pipeline: PipelineStage[] = rawPipeline.map(({ stage, count, isActive }) => ({
    stage,
    count,
    isActive,
  }));
  const total = pipelineInput.length || 1;
  const conversionRate = total > 0 ? Math.round((siteVisitCount / total) * 10000) / 100 : 0;
  const conversionTrend =
    siteVisitCount > 0
      ? `${siteVisitCount} of ${total} lead${total === 1 ? "" : "s"} booked a visit`
      : "No site visits booked yet";

  const t = leadsToday ?? 0;
  const y = leadsYesterday ?? 0;
  const leadDeltaPct =
    y > 0 ? Math.round(Math.abs(((t - y) / y) * 100)) : t > 0 ? 100 : 0;
  const leadTrendUp = t >= y;
  const leadTrend =
    y <= 0
      ? t > 0
        ? "New leads today"
        : "No new leads yet today"
      : `${leadTrendUp ? "+" : "-"}${leadDeltaPct}% vs yesterday`;

  const stats: DashboardStat[] = [
    {
      label: "New Leads Today",
      value: t,
      trend: leadTrend,
      trendUp: leadTrendUp,
      sparkline: sparklineToward(t),
      sparkColor: "#a78bfa",
      href: "/dashboard/leads?filter=today",
    },
    {
      label: "Total Leads",
      value: totalLeads ?? rows.length,
      trend: "All time in CRM",
      trendUp: true,
      sparkline: sparklineToward(totalLeads ?? rows.length),
      sparkColor: "#38bdf8",
      href: "/dashboard/leads",
    },
    {
      label: "Hot Leads",
      value: hotLeads,
      trend: "Score ≥ 70",
      trendUp: true,
      valueColor: "#FF6B35",
      href: "/dashboard/leads?bucket=hot",
      sparkline: sparklineToward(hotLeads),
      sparkColor: "#fb923c",
    },
    {
      label: "Upcoming Visits",
      value: visitsUpcoming ?? 0,
      trend: (visitsUpcoming ?? 0) > 0 ? "Future visits scheduled" : "No visits scheduled",
      trendUp: (visitsUpcoming ?? 0) > 0,
      sparkline: sparklineToward(visitsUpcoming ?? 0),
      sparkColor: "#f472b6",
      href: "/dashboard/visits",
    },
  ];

  const sourceMap = new Map<string, number>();
  const sourceRows = rows.filter((l) => new Date(l.created_at) >= since30d);
  for (const l of sourceRows.length ? sourceRows : rows) {
    const label = leadSourceLabel(l);
    sourceMap.set(label, (sourceMap.get(label) ?? 0) + 1);
  }
  const sourceTotal = Array.from(sourceMap.values()).reduce((a, b) => a + b, 0) || 1;
  const leadSources: LeadSourceItem[] = Array.from(sourceMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([source, count]) => ({
      source,
      count,
      percentage: Math.round((count / sourceTotal) * 100),
    }));

  const leads: LeadItem[] = rowsWithActivity.slice(0, 6).map((l) => {
    const name = l.name?.trim() || "Unknown";
    return {
      id: l.lead_id || l.id,
      name,
      initials: initials(name),
      phone: l.phone ?? undefined,
      email: l.email ?? undefined,
      source: leadSourceLabel(l),
      lastMessage: l.preview,
      lastActiveAt: l.lastActiveAt,
      time: formatWhatsAppMessageTime(l.lastActiveAt),
      score: typeof l.score === "number" ? l.score : 0,
      status: resolveLeadDisplayStatus(l.status, l.stage, l.score),
      unread: leadNeedsReply(l) ? 1 : 0,
    };
  });

  const dbVisitLeadIds = new Set(
    (visitRowsUpcoming ?? []).map((v) => (v as { lead_id?: string }).lead_id).filter(Boolean) as string[],
  );
  const inferInputs = rows.map((l) => ({
    lead_id: l.lead_id,
    lead_uuid: l.id,
    name: l.name,
    phone: l.phone,
    stage: l.stage,
    status: l.status,
    project_name: l.property_interest?.trim() || (l as LeadRow & { primary_project_name?: string | null }).primary_project_name?.trim() || null,
    chat: [] as { message_body: string; created_at?: string; direction: "inbound" | "outbound"; sender_type: string }[],
    reference_iso: l.created_at,
  }));
  const inferredVisits = buildInferredSiteVisits(inferInputs, dbVisitLeadIds);

  const siteVisits: VisitItem[] = [
    ...(visitRowsUpcoming ?? []).map((v) => {
    const row = v as {
      scheduled_at: string;
      status: string | null;
      project_name: string | null;
      leads?: unknown;
    };
    return {
      leadName: visitLeadName(row.leads),
      project: row.project_name?.trim() || visitLeadProject(row.leads) || "TBD",
      time: format(new Date(row.scheduled_at), "EEE d MMM · h:mm a"),
      salesperson: "Vaani",
      status: visitStatusLabel(row.status, row.scheduled_at),
    };
  }),
    ...inferredVisits
      .filter((iv) => new Date(iv.scheduled_at).getTime() >= now.getTime())
      .map((iv) => ({
        leadName: iv.lead_name ?? "Lead",
        project: iv.project_name?.trim() || "TBD",
        time: format(new Date(iv.scheduled_at), "EEE d MMM · h:mm a"),
        salesperson: "Vaani",
        status: visitStatusLabel(iv.status, iv.scheduled_at),
      })),
  ];

  const convToday = (convRows ?? []).filter((c) => {
    const ts = (c as { timestamp?: string | null }).timestamp;
    if (!ts) return false;
    const tms = new Date(ts).getTime();
    return tms >= startOfToday.getTime() && tms < startOfTomorrow.getTime();
  }) as Array<{ lead_id: string | null; direction: string; metadata?: Record<string, unknown> | null }>;

  const convYesterday = (convRowsYesterday ?? []) as Array<{
    lead_id: string | null;
    direction: string;
    metadata?: Record<string, unknown> | null;
  }>;

  // Prefer messages table (WhatsApp source of truth); fall back to legacy conversations rows.
  for (const c of convToday) {
    if (c.lead_id) conversationLeadsToday.add(c.lead_id);
  }
  for (const c of convYesterday) {
    if (c.lead_id) conversationLeadsYesterday.add(c.lead_id);
  }

  const outboundToday = convToday.filter((c) => c.direction === "outbound").length + messagesToday;
  const outboundYesterday =
    convYesterday.filter((c) => c.direction === "outbound").length + messagesYesterday;
  const remindersToday = convToday.filter((c) => {
    if (c.direction !== "outbound") return false;
    const meta = c.metadata ?? {};
    const kind = String(meta.kind ?? meta.type ?? meta.template ?? "").toLowerCase();
    return kind.includes("reminder") || kind.includes("follow");
  }).length;
  const remindersYesterday = convYesterday.filter((c) => {
    if (c.direction !== "outbound") return false;
    const meta = c.metadata ?? {};
    const kind = String(meta.kind ?? meta.type ?? meta.template ?? "").toLowerCase();
    return kind.includes("reminder") || kind.includes("follow");
  }).length;

  const { count: noShowToday } = await supabase
    .from("site_visits")
    .select("id", { count: "exact", head: true })
    .eq("client_id", clientId)
    .eq("status", "no_show")
    .gte("scheduled_at", startOfToday.toISOString())
    .lt("scheduled_at", startOfTomorrow.toISOString());

  const { count: noShowYesterday } = await supabase
    .from("site_visits")
    .select("id", { count: "exact", head: true })
    .eq("client_id", clientId)
    .eq("status", "no_show")
    .gte("scheduled_at", startOfYesterday.toISOString())
    .lt("scheduled_at", startOfToday.toISOString());

  const aiActivity: AIActivitySummary = {
    conversations: {
      value: conversationLeadsToday.size,
      trend: trendPct(conversationLeadsToday.size, conversationLeadsYesterday.size),
    },
    messages: {
      value: outboundToday,
      trend: trendPct(outboundToday, outboundYesterday),
    },
    reminders: {
      value: remindersToday,
      trend: trendPct(remindersToday, remindersYesterday),
    },
    noShowFollowups: {
      value: noShowToday ?? 0,
      trend: trendPct(noShowToday ?? 0, noShowYesterday ?? 0),
    },
  };

  const leadNameById = new Map(rows.map((l) => [l.lead_id, l.name?.trim() || "Lead"]));

  let activities: ActivityItem[] = buildRecentFromTimeline(timelineEvents, leadNameById);

  if (activities.length === 0 && (activityRows ?? []).length > 0) {
    activities = (activityRows ?? []).map((a) => {
      const row = a as {
        id: string;
        type: string | null;
        content: string | null;
        created_at: string;
        timestamp: string | null;
        lead_id: string | null;
      };
      const at = row.timestamp || row.created_at;
      return {
        id: row.id,
        time: formatWhatsAppMessageTime(at),
        type: mapActivityType(row.type, row.content),
        description: (row.content || row.type || "Activity").slice(0, 80),
        entity: leadNameById.get(row.lead_id ?? "") ?? row.lead_id ?? "Lead",
      };
    });
  }

  const inboxUnread = await fetchInboxUnreadCount(supabase, clientId);

  const leadKeys = rows.map((l) => l.lead_id).filter(Boolean);
  let crmSync: CrmSyncSummary = {
    connected: true,
    leadsCreated: t,
    leadsUpdated: 0,
    activitiesLogged: outboundToday,
    errors: 0,
    lastSync: "Just now",
    nextSync: "Automatic",
  };

  if (leadKeys.length) {
    const since7d = addDays(now, -7);
    const { data: syncRows } = await db
      .from("sync_logs")
      .select("id, status, event_type, created_at")
      .in("lead_id", leadKeys.slice(0, 400))
      .gte("created_at", since7d.toISOString())
      .order("created_at", { ascending: false })
      .limit(200);

    const logs = syncRows ?? [];
    const ok = (s: string | null | undefined) => {
      const x = String(s ?? "").toLowerCase();
      return x === "success" || x === "ok" || x === "completed";
    };
    const errors = logs.filter((r) => !ok((r as { status?: string }).status)).length;
    const last = logs[0] as { created_at?: string } | undefined;
    crmSync = {
      connected: true,
      leadsCreated: logs.filter((r) =>
        String((r as { event_type?: string }).event_type ?? "")
          .toLowerCase()
          .includes("create"),
      ).length,
      leadsUpdated: logs.filter((r) =>
        String((r as { event_type?: string }).event_type ?? "")
          .toLowerCase()
          .includes("update"),
      ).length,
      activitiesLogged: logs.length,
      errors,
      lastSync: last?.created_at ? formatWhatsAppMessageTime(last.created_at) : "No sync yet",
      nextSync: "Automatic",
    };
  }

  const briefingItems = buildBriefingItems({
    leadsToday: t,
    visitsToday: (visitRowsToday ?? []).length,
    hotLeads,
    inboxUnread,
    messagesToday: outboundToday,
    leadsTodayRows: rows.filter((l) => {
      const ms = new Date(l.created_at).getTime();
      return ms >= startOfToday.getTime() && ms < startOfTomorrow.getTime();
    }),
    visitsTodayRows: (visitRowsToday ?? []).map((v) => {
      const row = v as {
        scheduled_at: string;
        project_name: string | null;
        leads?: unknown;
      };
      return {
        leadName: visitLeadName(row.leads),
        project: row.project_name?.trim() || visitLeadProject(row.leads) || "TBD",
        time: format(new Date(row.scheduled_at), "h:mm a"),
      };
    }),
    hotLeadRows: rows.filter(
      (l) => String(l.status ?? "").toLowerCase() === "hot" || (typeof l.score === "number" && l.score >= 70),
    ),
    awaitingReplyRows: rows.filter((l) =>
      leadNeedsReply({
        last_customer_message_at: l.last_customer_message_at,
        last_agent_response_at: l.last_agent_response_at,
      }),
    ),
  });

  return {
    stats,
    pipeline,
    conversionRate,
    conversionTrend,
    leads,
    siteVisits,
    leadSources,
    aiActivity,
    activities,
    briefingItems,
    crmSync,
    inboxUnread,
    totalLeads: totalLeads ?? rows.length,
  };
}
