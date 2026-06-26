import type { SupabaseClient } from "@supabase/supabase-js";
import { parseRescheduleHistory } from "@/lib/site-visits/reschedule-history";
import {
  looksLikeBookingTimestamp,
  parseAnyVisitScheduleFromChat,
  parseProjectFromChat,
  type ChatLine,
} from "@/lib/site-visits/parse-visit-from-chat";
import { dedupeActiveSiteVisits } from "@/lib/site-visits/dedupe-active-site-visits";
import { buildInferredSiteVisits } from "@/lib/site-visits/infer-pending-visits";
import { enrichLeadWithMessageScore } from "@/lib/leads/resolve-lead-score";

export type SiteVisitRow = {
  id: string;
  lead_id: string;
  lead_name: string | null;
  lead_phone: string | null;
  project_name: string | null;
  scheduled_at: string;
  status: string | null;
  maps_link: string | null;
  created_at: string;
  completed_at: string | null;
  lead_rating: number | null;
  reschedule_count: number | null;
  reschedule_history?: ReturnType<typeof parseRescheduleHistory>;
  no_show_message_sent?: boolean | null;
  lead_stage?: string | null;
  inferred?: boolean;
};

type LeadMini = {
  lead_id: string;
  id: string;
  name: string | null;
  phone: string | null;
  ad_project: string | null;
  primary_project_name: string | null;
  property_interest: string | null;
  stage: string | null;
  status: string | null;
  score: number | null;
  created_at: string;
  next_follow_up: string | null;
};

type ProjectMini = { name: string | null; display_name: string | null; map_link: string | null };

function pickResolvedVisitTime(
  candidate: string | null | undefined,
  createdAt: string,
): string | null {
  if (!candidate) return null;
  const t = new Date(candidate).getTime();
  if (Number.isNaN(t)) return null;
  if (looksLikeBookingTimestamp(candidate, createdAt)) return null;
  return candidate;
}

function resolveScheduledAt(
  v: {
    scheduled_at: string;
    created_at: string;
    rescheduled_at?: string | null;
    reschedule_history?: unknown;
  },
  chat: ChatLine[],
  lead?: Pick<LeadMini, "next_follow_up" | "stage">,
): string {
  const stampLooksWrong =
    looksLikeBookingTimestamp(v.scheduled_at, v.created_at) ||
    Boolean(v.rescheduled_at && looksLikeBookingTimestamp(v.scheduled_at, v.rescheduled_at));

  if (!stampLooksWrong) return v.scheduled_at;

  const history = parseRescheduleHistory(v.reschedule_history);
  for (let i = history.length - 1; i >= 0; i--) {
    const entry = history[i];
    const to = entry?.to;
    if (!to) continue;
    const t = new Date(to).getTime();
    if (Number.isNaN(t)) continue;
    if (entry?.at && looksLikeBookingTimestamp(to, entry.at)) continue;
    if (looksLikeBookingTimestamp(to, v.created_at)) continue;
    return to;
  }

  const fromLead = pickResolvedVisitTime(lead?.next_follow_up, v.created_at);
  if (fromLead) return fromLead;

  const parsed = parseAnyVisitScheduleFromChat(chat, v.created_at);
  return parsed ? parsed.toISOString() : v.scheduled_at;
}

function mapLinkForProject(
  name: string | null | undefined,
  projectRows: ProjectMini[],
): string | null {
  const norm = String(name ?? "")
    .toLowerCase()
    .replace(/-/g, " ")
    .trim();
  if (!norm) return null;
  for (const raw of projectRows) {
    const dn = String(raw.display_name ?? raw.name ?? "")
      .toLowerCase()
      .trim();
    const nm = String(raw.name ?? "")
      .toLowerCase()
      .replace(/-/g, " ")
      .trim();
    if (dn.includes(norm) || norm.includes(dn) || nm.includes(norm) || norm.includes(nm)) {
      return raw.map_link?.trim() || null;
    }
  }
  return null;
}

/** Load enriched site visits (DB rows + chat-inferred) for a client dashboard. */
export async function loadClientSiteVisits(
  db: SupabaseClient,
  clientId: string,
): Promise<SiteVisitRow[]> {
  const { data: visitsRows } = await db
    .from("site_visits")
    .select(
      "id, lead_id, project_name, scheduled_at, status, maps_link, created_at, completed_at, lead_rating, feedback, reschedule_count, rescheduled_at, reschedule_history, no_show_message_sent",
    )
    .eq("client_id", clientId)
    .not("status", "eq", "cancelled")
    .order("scheduled_at", { ascending: false })
    .limit(800);

  const { data: leadMini } = await db
    .from("leads")
    .select(
      "lead_id, id, name, phone, ad_project, primary_project_name, property_interest, stage, status, score, created_at, next_follow_up",
    )
    .eq("client_id", clientId)
    .limit(8000);

  const { data: projectRows } = await db
    .from("projects")
    .select("name, display_name, map_link")
    .eq("client_id", clientId)
    .eq("is_active", true);

  const projects = (projectRows ?? []) as ProjectMini[];
  const mapForProject = (name: string | null) => mapLinkForProject(name, projects);

  const nameByLead = new Map<string, { name: string | null; phone: string | null }>();
  const uuidByLeadText = new Map<string, string>();
  const projectByLead = new Map<string, string | null>();
  const leadMetaByText = new Map<string, Pick<LeadMini, "stage" | "next_follow_up">>();
  for (const r of leadMini ?? []) {
    const row = r as LeadMini;
    nameByLead.set(row.lead_id, { name: row.name, phone: row.phone });
    uuidByLeadText.set(row.lead_id, row.id);
    leadMetaByText.set(row.lead_id, { stage: row.stage, next_follow_up: row.next_follow_up });
    projectByLead.set(
      row.lead_id,
      row.primary_project_name?.trim() ||
        row.ad_project?.trim() ||
        row.property_interest?.trim() ||
        null,
    );
  }

  const leadUuids = [...uuidByLeadText.values()];
  const messagesByUuid = new Map<string, ChatLine[]>();
  if (leadUuids.length > 0) {
    const batchSize = 80;
    const pageSize = 1000;
    for (let i = 0; i < leadUuids.length; i += batchSize) {
      const batch = leadUuids.slice(i, i + batchSize);
      for (let offset = 0; ; offset += pageSize) {
        const { data: msgRows } = await db
          .from("messages")
          .select("lead_id, message_body, created_at, sender_type, direction")
          .in("lead_id", batch)
          .order("created_at", { ascending: true })
          .range(offset, offset + pageSize - 1);

        if (!msgRows?.length) break;

        for (const raw of msgRows) {
          const m = raw as ChatLine & { lead_id: string };
          const list = messagesByUuid.get(m.lead_id) ?? [];
          list.push(m);
          messagesByUuid.set(m.lead_id, list);
        }

        if (msgRows.length < pageSize) break;
      }
    }
  }

  const dedupedVisitRows = dedupeActiveSiteVisits(
    (visitsRows ?? []) as {
      id: string;
      lead_id: string;
      scheduled_at: string;
      status: string | null;
      rescheduled_at?: string | null;
      created_at: string;
    }[],
  );

  const visits: SiteVisitRow[] = dedupedVisitRows.map((raw) => {
    const v = raw as {
      id: string;
      lead_id: string;
      project_name: string | null;
      scheduled_at: string;
      status: string | null;
      maps_link: string | null;
      created_at: string;
      completed_at: string | null;
      lead_rating: number | null;
      reschedule_count: number | null;
      rescheduled_at: string | null;
      reschedule_history: unknown;
      no_show_message_sent: boolean | null;
    };
    const meta = nameByLead.get(v.lead_id);
    const leadUuid = uuidByLeadText.get(v.lead_id);
    const chat = leadUuid ? (messagesByUuid.get(leadUuid) ?? []) : [];

    const project_name =
      v.project_name?.trim() ||
      projectByLead.get(v.lead_id) ||
      parseProjectFromChat(chat) ||
      null;

    const scheduled_at = resolveScheduledAt(v, chat, leadMetaByText.get(v.lead_id));

    return {
      id: v.id,
      lead_id: v.lead_id,
      lead_name: meta?.name ?? null,
      lead_phone: meta?.phone ?? null,
      project_name,
      scheduled_at,
      status: v.status,
      maps_link: v.maps_link?.trim() || mapForProject(project_name) || null,
      created_at: v.created_at,
      completed_at: v.completed_at,
      lead_rating: v.lead_rating,
      reschedule_count: v.reschedule_count,
      reschedule_history: parseRescheduleHistory(v.reschedule_history),
      no_show_message_sent: v.no_show_message_sent,
      lead_stage: leadMetaByText.get(v.lead_id)?.stage ?? null,
    };
  });

  const existingVisitLeadIds = new Set(visits.map((v) => v.lead_id));
  const inferInputs = (leadMini ?? []).map((raw) => {
    const row = raw as LeadMini;
    const chat = messagesByUuid.get(row.id) ?? [];
    const enriched = enrichLeadWithMessageScore({
      stage: row.stage,
      status: row.status,
      score: row.score,
      inboundMessages: chat.filter((m) => m.direction === "inbound"),
      outboundMessages: chat.filter((m) => m.direction === "outbound"),
    });
    return {
      lead_id: row.lead_id,
      lead_uuid: row.id,
      name: row.name,
      phone: row.phone,
      stage: enriched.stage,
      status: enriched.status,
      project_name: projectByLead.get(row.lead_id) ?? null,
      chat,
      reference_iso: row.created_at,
    };
  });

  const inferredRaw = buildInferredSiteVisits(inferInputs, existingVisitLeadIds, mapForProject);
  const inferred = inferredRaw.map((v) => ({
    ...v,
    lead_stage: leadMetaByText.get(v.lead_id)?.stage ?? null,
  }));

  return [...visits, ...inferred].sort(
    (a, b) => new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime(),
  );
}

/** Lightweight site visits for dashboard home — no chat inference or full lead scan. */
export async function fetchDashboardSiteVisits(
  db: SupabaseClient,
  clientId: string,
): Promise<SiteVisitRow[]> {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const { data: visitsRows } = await db
    .from("site_visits")
    .select(
      "id, lead_id, project_name, scheduled_at, status, maps_link, created_at, completed_at, lead_rating, reschedule_count, no_show_message_sent",
    )
    .eq("client_id", clientId)
    .not("status", "eq", "cancelled")
    .gte("scheduled_at", startOfToday.toISOString())
    .order("scheduled_at", { ascending: true })
    .limit(40);

  if (!visitsRows?.length) return [];

  const leadIds = [...new Set(visitsRows.map((v) => (v as { lead_id?: string }).lead_id).filter(Boolean))] as string[];
  const { data: leadRows } = await db
    .from("leads")
    .select("lead_id, name, phone, stage")
    .eq("client_id", clientId)
    .in("lead_id", leadIds);

  const leadById = new Map<string, { name: string | null; phone: string | null; stage: string | null }>();
  for (const r of leadRows ?? []) {
    const row = r as { lead_id: string; name: string | null; phone: string | null; stage: string | null };
    leadById.set(row.lead_id, { name: row.name, phone: row.phone, stage: row.stage });
  }

  return visitsRows.map((v) => {
    const row = v as {
      id: string;
      lead_id: string;
      project_name: string | null;
      scheduled_at: string;
      status: string | null;
      maps_link: string | null;
      created_at: string;
      completed_at: string | null;
      lead_rating: number | null;
      reschedule_count: number | null;
      no_show_message_sent?: boolean | null;
    };
    const lead = leadById.get(row.lead_id);
    return {
      id: row.id,
      lead_id: row.lead_id,
      lead_name: lead?.name ?? null,
      lead_phone: lead?.phone ?? null,
      project_name: row.project_name,
      scheduled_at: row.scheduled_at,
      status: row.status,
      maps_link: row.maps_link,
      created_at: row.created_at,
      completed_at: row.completed_at,
      lead_rating: row.lead_rating,
      reschedule_count: row.reschedule_count,
      no_show_message_sent: row.no_show_message_sent ?? null,
      lead_stage: lead?.stage ?? null,
    };
  });
}

const TERMINAL_STATUSES = new Set(["completed", "no_show", "cancelled", "site_visit_no_show"]);
const TERMINAL_LEAD_STAGES = new Set(["site_visit_completed", "lost", "closed", "junk"]);

export function isUpcomingSiteVisit(
  visit: Pick<SiteVisitRow, "scheduled_at" | "status" | "completed_at" | "lead_stage">,
  now = new Date(),
): boolean {
  const status = String(visit.status ?? "").toLowerCase();
  if (TERMINAL_STATUSES.has(status) || visit.completed_at) return false;

  const visitMs = new Date(visit.scheduled_at).getTime();
  if (Number.isNaN(visitMs) || visitMs < now.getTime()) return false;

  const leadStage = String(visit.lead_stage ?? "").toLowerCase();
  if (leadStage === "site_visit_no_show") {
    // Past no-show is terminal; a future slot means the lead rescheduled.
    return true;
  }
  if (leadStage && TERMINAL_LEAD_STAGES.has(leadStage)) return false;

  return true;
}

export function isSiteVisitToday(
  visit: Pick<SiteVisitRow, "scheduled_at" | "status">,
  startOfToday: Date,
  startOfTomorrow: Date,
): boolean {
  const status = String(visit.status ?? "").toLowerCase();
  if (status === "cancelled") return false;
  const t = new Date(visit.scheduled_at).getTime();
  return t >= startOfToday.getTime() && t < startOfTomorrow.getTime();
}
