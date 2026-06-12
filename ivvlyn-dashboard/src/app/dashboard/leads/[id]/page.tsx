import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import type { Channel } from "@/lib/types";
import { activityOccurredAt } from "@/lib/activities/time";
import { loadMergedThreadForLead } from "@/lib/conversations/load-thread";
import DashboardRealtime from "@/components/dashboard/realtime/DashboardRealtime";
import LeadDetailClient from "@/components/dashboard/LeadDetailClient";
import { mapDbLeadRowToLead } from "@/lib/leads/map-db-lead";

const LEAD_DETAIL_SELECT =
  "id, lead_id, name, phone, email, instagram_psid, score, status, stage, channel, primary_source, sources, budget, bhk_preference, location_preference, created_at, last_contact_at, mode, dnd, preferred_lang, follow_up_step, next_follow_up, assigned_to, property_interest, ad_project, primary_project_name, assigned_to_user_id, inbox_status, first_response_due_at, sla_breached_at, last_customer_message_at, last_agent_response_at" as const;

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: rawId } = await params;
  const leadId = decodeURIComponent(rawId).trim();

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return (
      <div className="p-8 pt-0 text-white">
        <h1 className="text-[22px] font-medium">Lead detail</h1>
        <p className="mt-2 text-[13px] text-[#737373]">Configure Supabase env vars to load real data.</p>
      </div>
    );
  }

  const { data: authData } = await supabase.auth.getUser();
  const user = authData.user;
  if (!user) {
    return (
      <div className="p-8 pt-0 text-white">
        <h1 className="text-[22px] font-medium">Lead detail</h1>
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
      <div className="p-8 pt-0 text-white">
        <h1 className="text-[22px] font-medium">Lead detail</h1>
        <p className="mt-2 text-[13px] text-[#737373]">No client linked to this account.</p>
      </div>
    );
  }

  const db = createServiceRoleClient() ?? supabase;

  let leadRow: Record<string, unknown> | null = null;
  const { data: byLeadId } = await db
    .from("leads")
    .select(LEAD_DETAIL_SELECT)
    .eq("client_id", clientId)
    .eq("lead_id", leadId)
    .maybeSingle();
  leadRow = byLeadId as Record<string, unknown> | null;

  if (!leadRow && /^[0-9a-f-]{36}$/i.test(leadId)) {
    const { data: byUuid } = await db
      .from("leads")
      .select(LEAD_DETAIL_SELECT)
      .eq("client_id", clientId)
      .eq("id", leadId)
      .maybeSingle();
    leadRow = byUuid as Record<string, unknown> | null;
  }

  if (!leadRow) {
    return (
      <div className="p-8 pt-0 text-white">
        <h1 className="text-[22px] font-medium">Lead detail</h1>
        <p className="mt-2 text-[13px] text-[#737373]">Lead not found.</p>
      </div>
    );
  }

  const mapped = mapDbLeadRowToLead(leadRow, clientId);
  const canonicalLeadId = mapped.lead_id;

  const { data: activityRows } = await db
    .from("activities")
    .select("id, timestamp, created_at, direction, channel, content, type")
    .eq("client_id", clientId)
    .eq("lead_id", canonicalLeadId)
    .order("timestamp", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(200);

  const activityItems = (activityRows ?? [])
    .map((r) => {
      const at = activityOccurredAt(r);
      if (!at) return null;
      return {
        id: `activity:${r.id}`,
        created_at: at,
        direction: r.direction,
        channel: r.channel,
        content: r.content,
        type: r.type,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const modeEvents = activityItems.filter((t) => t.type === "mode_change");
  const lastModeEvent = modeEvents.length ? modeEvents[modeEvents.length - 1] : null;

  const svc = createServiceRoleClient();
  const threadMessages = await loadMergedThreadForLead(supabase, svc, clientId, canonicalLeadId);
  const messageItems = threadMessages.map((tm) => ({
    id: `message:${tm.id}`,
    created_at: tm.created_at,
    direction: tm.direction,
    channel: (tm.channel ?? "whatsapp") as string,
    content: tm.message,
    type: tm.is_automated ? "automated_message" : "message",
  }));

  const timeline = [...activityItems, ...messageItems].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );

  return (
    <>
      <DashboardRealtime clientId={clientId} />
      <div className="p-3 pt-0 text-white sm:p-8">
        <LeadDetailClient
          lead={{
            lead_id: mapped.lead_id,
            name: mapped.name,
            phone: mapped.phone,
            email: mapped.email ?? null,
            instagram_psid: mapped.instagram_psid ?? null,
            channel: mapped.channel as Channel,
            score: mapped.score,
            status: mapped.status,
            mode: mapped.mode,
            budget: mapped.budget,
            bhk_preference: mapped.bhk_preference,
            location_preference: mapped.location_preference,
            source: mapped.source,
            created_at: mapped.created_at,
            last_contact: mapped.last_contact,
            follow_up_step: mapped.follow_up_step ?? null,
            stage: mapped.stage,
            dnd: mapped.dnd ?? false,
            preferred_lang: mapped.preferred_lang ?? null,
            assigned_to: mapped.assigned_to ?? null,
            visit_date: mapped.visit_date ?? null,
            visit_time: mapped.visit_time ?? null,
            property_interest:
              mapped.property_interest ??
              (leadRow.primary_project_name as string | null) ??
              (leadRow.ad_project as string | null) ??
              null,
            all_sources: mapped.all_sources ?? null,
            owner_summary: mapped.owner_summary ?? null,
            urgency: mapped.urgency ?? null,
            intent: mapped.intent ?? null,
            assigned_to_user_id: (leadRow.assigned_to_user_id as string | null) ?? null,
            inbox_status: (leadRow.inbox_status as string | null) ?? null,
            first_response_due_at: (leadRow.first_response_due_at as string | null) ?? null,
            sla_breached_at: (leadRow.sla_breached_at as string | null) ?? null,
            last_customer_message_at: (leadRow.last_customer_message_at as string | null) ?? null,
            last_agent_response_at: (leadRow.last_agent_response_at as string | null) ?? null,
          }}
          timeline={timeline}
          defaultTakenOverAt={lastModeEvent?.created_at ?? null}
        />
      </div>
    </>
  );
}
