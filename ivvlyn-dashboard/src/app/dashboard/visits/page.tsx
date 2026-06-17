import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import DashboardRealtime from "@/components/dashboard/realtime/DashboardRealtime";
import SiteVisitsClient, { type SiteVisitRow } from "@/components/dashboard/visits/SiteVisitsClient";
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

export default async function VisitsPage() {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return (
      <div className="p-8 text-white">
        <h1 className="text-[20px] font-medium">Site visits</h1>
        <p className="mt-2 text-[13px] text-[#737373]">Configure Supabase env vars to load real data.</p>
      </div>
    );
  }

  const { data: authData } = await supabase.auth.getUser();
  const user = authData.user;
  if (!user) {
    return (
      <div className="p-8 text-white">
        <h1 className="text-[20px] font-medium">Site visits</h1>
        <p className="mt-2 text-[13px] text-[#737373]">Please sign in again.</p>
      </div>
    );
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("client_id")
    .eq("id", user.id)
    .maybeSingle();

  const clientId = (profile as { client_id?: string | null } | null)?.client_id ?? null;
  if (!clientId) {
    return (
      <div className="p-8 text-white">
        <h1 className="text-[20px] font-medium">Site visits</h1>
        <p className="mt-2 text-[13px] text-[#737373]">No client linked to this account.</p>
      </div>
    );
  }

  const db = createServiceRoleClient() ?? supabase;

  const { data: visitsRows } = await db
    .from("site_visits")
    .select(
      "id, lead_id, project_name, scheduled_at, status, maps_link, created_at, completed_at, lead_rating, feedback, reschedule_count, rescheduled_at, reschedule_history, no_show_message_sent"
    )
    .eq("client_id", clientId)
    .not("status", "eq", "cancelled")
    .order("scheduled_at", { ascending: false })
    .limit(800);

  const { data: leadMini } = await db
    .from("leads")
    .select("lead_id, id, name, phone, ad_project, primary_project_name, property_interest, stage, status, score, created_at")
    .eq("client_id", clientId)
    .limit(8000);

  const { data: projectRows } = await db
    .from("projects")
    .select("name, display_name, map_link")
    .eq("client_id", clientId)
    .eq("is_active", true);

  type ProjectMini = { name: string | null; display_name: string | null; map_link: string | null };

  function mapLinkForProject(name: string | null | undefined): string | null {
    const norm = String(name ?? "")
      .toLowerCase()
      .replace(/-/g, " ")
      .trim();
    if (!norm) return null;
    for (const raw of projectRows ?? []) {
      const p = raw as ProjectMini;
      const dn = String(p.display_name ?? p.name ?? "")
        .toLowerCase()
        .trim();
      const nm = String(p.name ?? "")
        .toLowerCase()
        .replace(/-/g, " ")
        .trim();
      if (dn.includes(norm) || norm.includes(dn) || nm.includes(norm) || norm.includes(nm)) {
        return p.map_link?.trim() || null;
      }
    }
    return null;
  }

  type LeadMini = {
    lead_id: string;
    id: string;
    name: string | null;
    phone: string | null;
    ad_project: string | null;
    primary_project_name: string | null;
    property_interest: string | null;
  };

  const nameByLead = new Map<string, { name: string | null; phone: string | null }>();
  const uuidByLeadText = new Map<string, string>();
  const projectByLead = new Map<string, string | null>();
  for (const r of leadMini ?? []) {
    const row = r as LeadMini;
    nameByLead.set(row.lead_id, { name: row.name, phone: row.phone });
    uuidByLeadText.set(row.lead_id, row.id);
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
    const { data: msgRows } = await db
      .from("messages")
      .select("lead_id, message_body, created_at, sender_type, direction")
      .in("lead_id", leadUuids)
      .order("created_at", { ascending: true })
      .limit(12000);

    for (const raw of msgRows ?? []) {
      const m = raw as ChatLine & { lead_id: string };
      const list = messagesByUuid.get(m.lead_id) ?? [];
      list.push(m);
      messagesByUuid.set(m.lead_id, list);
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
    const chat = leadUuid ? messagesByUuid.get(leadUuid) ?? [] : [];

    let project_name =
      v.project_name?.trim() ||
      projectByLead.get(v.lead_id) ||
      parseProjectFromChat(chat) ||
      null;

    // Use Supabase scheduled_at (IST stored as UTC). Only backfill from chat when the row
    // was stamped at insert time — not a real agreed slot. Never override reschedules.
    let scheduled_at = v.scheduled_at;
    const hasAuthoritativeSchedule =
      (v.reschedule_count ?? 0) > 0 || Boolean(v.rescheduled_at?.trim());
    if (!hasAuthoritativeSchedule && looksLikeBookingTimestamp(v.scheduled_at, v.created_at)) {
      const parsed = parseAnyVisitScheduleFromChat(chat, v.created_at);
      if (parsed) scheduled_at = parsed.toISOString();
    }

    return {
      id: v.id,
      lead_id: v.lead_id,
      lead_name: meta?.name ?? null,
      lead_phone: meta?.phone ?? null,
      project_name,
      scheduled_at,
      status: v.status,
      maps_link: v.maps_link?.trim() || mapLinkForProject(project_name) || null,
      created_at: v.created_at,
      completed_at: v.completed_at,
      lead_rating: v.lead_rating,
      reschedule_count: v.reschedule_count,
      reschedule_history: parseRescheduleHistory(v.reschedule_history),
      no_show_message_sent: v.no_show_message_sent,
    };
  });

  const existingVisitLeadIds = new Set(visits.map((v) => v.lead_id));
  const inferInputs = (leadMini ?? []).map((raw) => {
    const row = raw as LeadMini & {
      stage: string | null;
      status: string | null;
      score: number | null;
      created_at: string;
    };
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

  const inferred = buildInferredSiteVisits(inferInputs, existingVisitLeadIds, mapLinkForProject);
  const allVisits = [...visits, ...inferred].sort(
    (a, b) => new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime(),
  );

  return (
    <>
      <DashboardRealtime clientId={clientId} />
      <div className="p-3 pt-2 text-white sm:p-8">
        <div className="mb-5 sm:mb-8">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-400/80">Pipeline</p>
          <h1 className="mt-2 text-[20px] font-semibold tracking-tight sm:text-[24px]">Site visits</h1>
          <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-[#a3a3a3]">
            Live visits scheduled through automation — same data your team sees in Supabase.
          </p>
        </div>
        <SiteVisitsClient visits={allVisits} />
      </div>
    </>
  );
}
