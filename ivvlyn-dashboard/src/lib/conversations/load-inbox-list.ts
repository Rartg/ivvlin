import type { SupabaseClient } from "@supabase/supabase-js";
import type { Channel } from "@/lib/types";
import type { TeamMember } from "@/components/dashboard/conversations/InboxTeamPanel";
import { CONVERSATIONS_LIST_SELECT } from "@/lib/conversations/conversations-select";
import { messageTableLeadUuidKeys } from "@/lib/conversations/n8n-messages";
import { isInternalInboxMarker, type ConversationRowInput } from "@/lib/conversations/thread-map";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export type InboxListItem = {
  lead_id: string;
  lead_uuid: string | null;
  lead_name: string | null;
  phone: string | null;
  email: string | null;
  channel: Channel;
  preview: string | null;
  created_at: string;
  score: number | null;
  mode: "ai" | "human";
  assigned_to_user_id: string | null;
  inbox_starred: boolean;
  first_response_due_at: string | null;
  inbox_locked_until: string | null;
  inbox_locked_by: string | null;
  last_customer_message_at: string | null;
  last_agent_response_at: string | null;
  latest_conversation_status: string | null;
  inbox_status: string | null;
};

const LEAD_SELECT =
  "id, lead_id, name, phone, email, score, mode, channel, assigned_to_user_id, inbox_status, first_response_due_at, sla_breached_at, last_customer_message_at, last_agent_response_at";

type LeadRow = {
  id: string;
  lead_id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  score: number | null;
  mode: "ai" | "human";
  channel: Channel;
  assigned_to_user_id: string | null;
  inbox_status: string | null;
  first_response_due_at: string | null;
  sla_breached_at: string | null;
  last_customer_message_at: string | null;
  last_agent_response_at: string | null;
  created_at?: string;
};

function mapLeadToItem(l: LeadRow, overrides?: Partial<InboxListItem>): InboxListItem {
  const resolved = l.inbox_status === "resolved";
  return {
    lead_id: l.lead_id,
    lead_uuid: l.id,
    lead_name: l.name,
    phone: l.phone,
    email: l.email,
    channel: l.channel,
    preview: overrides?.preview ?? null,
    created_at: overrides?.created_at ?? l.last_customer_message_at ?? l.created_at ?? new Date().toISOString(),
    score: l.score,
    mode: l.mode,
    assigned_to_user_id: l.assigned_to_user_id ?? null,
    inbox_starred: l.inbox_status === "pinned",
    first_response_due_at: l.first_response_due_at ?? null,
    inbox_locked_until: null,
    inbox_locked_by: null,
    last_customer_message_at: l.last_customer_message_at ?? null,
    last_agent_response_at: l.last_agent_response_at ?? null,
    latest_conversation_status: resolved ? "resolved" : overrides?.latest_conversation_status ?? null,
    inbox_status: l.inbox_status ?? null,
    ...overrides,
  };
}

/** Targeted n8n preview backfill for list rows missing preview (max 25 leads). */
async function backfillN8nPreviews(items: InboxListItem[]): Promise<InboxListItem[]> {
  const svc = createServiceRoleClient();
  if (!svc) return items;

  const need = items.filter((i) => !i.preview?.trim() && i.lead_uuid).slice(0, 25);
  const uuids = messageTableLeadUuidKeys(need.map((i) => i.lead_uuid!));
  if (!uuids.length) return items;

  const { data: msgData } = await svc
    .from("messages")
    .select("lead_id, message_body, created_at")
    .in("lead_id", uuids)
    .order("created_at", { ascending: false })
    .limit(uuids.length * 3);

  const uuidToText = new Map(need.map((i) => [i.lead_uuid!, i.lead_id]));
  const latestByLead = new Map<string, { preview: string; created_at: string }>();

  for (const m of msgData ?? []) {
    const row = m as { lead_id: string; message_body: string | null; created_at: string | null };
    const textLeadId = uuidToText.get(String(row.lead_id || ""));
    if (!textLeadId) continue;
    if (latestByLead.has(textLeadId)) continue;
    const preview = (row.message_body || "").trim();
    if (!preview) continue;
    latestByLead.set(textLeadId, { preview, created_at: row.created_at || "" });
  }

  if (!latestByLead.size) return items;

  return items
    .map((row) => {
      const hit = latestByLead.get(row.lead_id);
      if (!hit) return row;
      const hitTime = new Date(hit.created_at).getTime();
      const rowTime = new Date(row.created_at).getTime();
      if (!row.preview || hitTime >= rowTime) {
        return { ...row, preview: hit.preview, created_at: hit.created_at || row.created_at };
      }
      return row;
    })
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export async function fetchInboxList(
  supabase: SupabaseClient,
  clientId: string,
  activeLeadId: string | null,
): Promise<{ team: TeamMember[]; items: InboxListItem[]; resolvedActiveLeadId: string | null }> {
  const [teamRes, convRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email, inbox_last_seen_at")
      .eq("client_id", clientId)
      .order("full_name", { ascending: true }),
    supabase
      .from("conversations")
      .select(CONVERSATIONS_LIST_SELECT)
      .eq("client_id", clientId)
      .order("timestamp", { ascending: false, nullsFirst: false })
      .limit(120),
  ]);

  const team = (teamRes.data ?? []) as TeamMember[];
  const convTyped = (convRes.data ?? []) as Array<{
    lead_id: string | null;
    content?: string | null;
    timestamp?: string | null;
    channel: Channel;
    conversation_status?: string | null;
  }>;

  const latestByLead = new Map<
    string,
    { preview: string | null; created_at: string; channel: Channel; conversation_status: string | null }
  >();
  const leadIds: string[] = [];

  for (const c of convTyped) {
    if (!c.lead_id) continue;
    if (latestByLead.has(c.lead_id)) continue;
    if (isInternalInboxMarker(c as unknown as ConversationRowInput)) continue;
    latestByLead.set(c.lead_id, {
      preview: typeof c.content === "string" ? c.content : null,
      created_at: c.timestamp ?? new Date(0).toISOString(),
      channel: c.channel,
      conversation_status: c.conversation_status ?? null,
    });
    leadIds.push(c.lead_id);
  }

  let leadRows: LeadRow[] = [];
  if (leadIds.length) {
    const { data } = await supabase
      .from("leads")
      .select(LEAD_SELECT)
      .eq("client_id", clientId)
      .in("lead_id", leadIds);
    leadRows = (data ?? []) as LeadRow[];
  }

  const leadMetaById = new Map(leadRows.map((l) => [l.lead_id, l]));

  let items: InboxListItem[] = Array.from(latestByLead.entries())
    .map(([leadId, latest]) => {
      const l = leadMetaById.get(leadId);
      const resolved =
        (latest.conversation_status ?? "").toLowerCase() === "resolved" ||
        (l?.inbox_status ?? "").toLowerCase() === "resolved";
      if (!l) {
        return {
          lead_id: leadId,
          lead_uuid: null,
          lead_name: null,
          phone: null,
          email: null,
          channel: latest.channel,
          preview: latest.preview,
          created_at: latest.created_at,
          score: null,
          mode: "ai" as const,
          assigned_to_user_id: null,
          inbox_starred: false,
          first_response_due_at: null,
          inbox_locked_until: null,
          inbox_locked_by: null,
          last_customer_message_at: null,
          last_agent_response_at: null,
          latest_conversation_status: resolved ? "resolved" : latest.conversation_status,
          inbox_status: null,
        };
      }
      return mapLeadToItem(l, {
        preview: latest.preview,
        created_at: latest.created_at,
        channel: latest.channel,
        latest_conversation_status: resolved ? "resolved" : latest.conversation_status,
      });
    })
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  if (items.length === 0) {
    const { data: recentLeadRows } = await supabase
      .from("leads")
      .select(`${LEAD_SELECT}, created_at`)
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .limit(30);
    items = ((recentLeadRows ?? []) as LeadRow[]).map((l) => mapLeadToItem(l));
  }

  const deepLinkPromise =
    activeLeadId && !items.some((i) => i.lead_id === activeLeadId)
      ? supabase
          .from("leads")
          .select(`${LEAD_SELECT}, created_at`)
          .eq("client_id", clientId)
          .eq("lead_id", activeLeadId)
          .maybeSingle()
      : Promise.resolve({ data: null });

  const [withPreviews, deepLinkRes] = await Promise.all([backfillN8nPreviews(items), deepLinkPromise]);

  items = withPreviews;
  const deep = deepLinkRes.data as LeadRow | null;
  if (deep) {
    items = [
      mapLeadToItem(deep, { created_at: deep.last_customer_message_at ?? deep.created_at }),
      ...items,
    ];
  }

  const resolvedActiveLeadId = activeLeadId ?? items[0]?.lead_id ?? null;
  return { team, items, resolvedActiveLeadId };
}
