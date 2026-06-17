import type { SupabaseClient } from "@supabase/supabase-js";
import type { Channel } from "@/lib/types";
import type { TeamMember } from "@/components/dashboard/conversations/InboxTeamPanel";
import { CONVERSATIONS_LIST_SELECT } from "@/lib/conversations/conversations-select";
import { fetchLatestN8nPreviewsByLeadUuid } from "@/lib/conversations/n8n-messages";
import {
  conversationTimeIso,
  inboxPreviewFromRow,
  type ConversationRowInput,
} from "@/lib/conversations/thread-map";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { compareInboxItems, isCtwaPrefillMessage, resolveInboxActivityTimestamp } from "@/lib/inbox/inbox-surface-message";

export type InboxListItem = {
  lead_id: string;
  lead_uuid: string | null;
  lead_name: string | null;
  phone: string | null;
  email: string | null;
  channel: Channel;
  preview: string | null;
  /** Last meaningful thread activity (for sort + list time). */
  created_at: string;
  lead_created_at: string;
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

function resolveLeadListActivity(l: LeadRow, preview: string | null, overrideAt?: string): string {
  const leadCreated = l.created_at ?? new Date().toISOString();
  if (overrideAt) return overrideAt;
  const candidate = l.last_customer_message_at ?? l.last_agent_response_at ?? leadCreated;
  return resolveInboxActivityTimestamp(leadCreated, preview ?? "", candidate);
}

function mapLeadToItem(l: LeadRow, overrides?: Partial<InboxListItem>): InboxListItem {
  const resolved = l.inbox_status === "resolved";
  const leadCreatedAt = l.created_at ?? new Date().toISOString();
  const preview = overrides?.preview ?? null;
  return {
    lead_id: l.lead_id,
    lead_uuid: l.id,
    lead_name: l.name,
    phone: l.phone,
    email: l.email,
    channel: l.channel,
    preview,
    created_at: overrides?.created_at ?? resolveLeadListActivity(l, preview),
    lead_created_at: leadCreatedAt,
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

/** Backfill previews from n8n `messages` — always prefer the latest row when newer. */
async function backfillN8nPreviews(
  items: InboxListItem[],
  supabase: SupabaseClient,
): Promise<InboxListItem[]> {
  const withUuid = items.filter((i) => i.lead_uuid);
  if (!withUuid.length) return items;

  const db = createServiceRoleClient() ?? supabase;
  const latestByLead = await fetchLatestN8nPreviewsByLeadUuid(
    db,
    withUuid.map((i) => ({
      uuid: i.lead_uuid!,
      textLeadId: i.lead_id,
      leadCreatedAt: i.lead_created_at,
    })),
  );

  if (!latestByLead.size) return items;

  return items
    .map((row) => {
      const hit = latestByLead.get(row.lead_id);
      if (!hit) return row;
      return {
        ...row,
        preview: hit.preview,
        created_at: hit.created_at || row.created_at,
      };
    })
    .sort(compareInboxItems);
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
      .limit(400),
  ]);

  const team = (teamRes.data ?? []) as TeamMember[];
  const convTyped = (convRes.data ?? []) as Array<{
    lead_id: string | null;
    content?: string | null;
    message?: string | null;
    timestamp?: string | null;
    channel: Channel;
    conversation_status?: string | null;
    metadata?: Record<string, unknown> | null;
    direction?: string | null;
  }>;

  const latestByLead = new Map<
    string,
    { preview: string | null; created_at: string; channel: Channel; conversation_status: string | null }
  >();
  const leadIds: string[] = [];

  for (const c of convTyped) {
    if (!c.lead_id) continue;
    if (latestByLead.has(c.lead_id)) continue;

    const row: ConversationRowInput = {
      id: c.lead_id,
      content: c.content,
      message: c.message,
      timestamp: c.timestamp,
      channel: c.channel,
      metadata: c.metadata ?? null,
      conversation_status: c.conversation_status ?? null,
      direction: c.direction ?? null,
    };

    const preview = inboxPreviewFromRow(row);
    if (!preview) continue;

    latestByLead.set(c.lead_id, {
      preview,
      created_at: conversationTimeIso(row),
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

  let convItems: InboxListItem[] = Array.from(latestByLead.entries())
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
          lead_created_at: latest.created_at,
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
    });

  const convByLeadId = new Map(convItems.map((i) => [i.lead_id, i]));

  const { data: recentLeadRows } = await supabase
    .from("leads")
    .select(`${LEAD_SELECT}, created_at`)
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(50);

  let items: InboxListItem[] = ((recentLeadRows ?? []) as LeadRow[]).map((l) => {
    const convHit = convByLeadId.get(l.lead_id);
    if (convHit) {
      return {
        ...mapLeadToItem(l),
        preview: convHit.preview,
        created_at: convHit.created_at,
        channel: convHit.channel,
        latest_conversation_status: convHit.latest_conversation_status,
      };
    }
    return mapLeadToItem(l);
  });

  for (const ci of convItems) {
    if (!items.some((i) => i.lead_id === ci.lead_id)) {
      items.push(ci);
    }
  }

  items.sort(compareInboxItems);

  const deepLinkPromise =
    activeLeadId && !items.some((i) => i.lead_id === activeLeadId)
      ? supabase
          .from("leads")
          .select(`${LEAD_SELECT}, created_at`)
          .eq("client_id", clientId)
          .eq("lead_id", activeLeadId)
          .maybeSingle()
      : Promise.resolve({ data: null });

  const [withPreviews, deepLinkRes] = await Promise.all([
    backfillN8nPreviews(items, supabase),
    deepLinkPromise,
  ]);

  items = withPreviews;
  const deep = deepLinkRes.data as LeadRow | null;
  if (deep && !items.some((i) => i.lead_id === deep.lead_id)) {
    items = [
      mapLeadToItem(deep, { created_at: deep.last_customer_message_at ?? deep.created_at }),
      ...items,
    ];
    items = await backfillN8nPreviews(items, supabase);
  }

  const resolvedActiveLeadId = activeLeadId ?? items[0]?.lead_id ?? null;
  return { team, items, resolvedActiveLeadId };
}
