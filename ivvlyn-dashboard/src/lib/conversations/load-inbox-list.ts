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
import { compareInboxItems, resolveInboxActivityTimestamp } from "@/lib/inbox/inbox-surface-message";
import { filterBillableLeads, isBrokerFormLead, type BrokerFormLeadFields } from "@/lib/leads/broker-form-lead";
import { leadIsSiteVisitBucket } from "@/lib/dashboard/pipeline-buckets";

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
  follow_up_step: number;
  follow_up_paused: boolean;
  stage: string | null;
  status: string | null;
  has_site_visit: boolean;
};

const LEAD_SELECT =
  "id, lead_id, name, phone, email, score, mode, channel, assigned_to_user_id, inbox_status, first_response_due_at, sla_breached_at, last_customer_message_at, last_agent_response_at, stage, status, message, follow_up_step, follow_up_paused, created_at, primary_project_name, property_interest, primary_source, sources";

// Keep the opened Inbox aligned with its badge. The badge evaluates up to 2,000
// rows, while the old 500-row cap could hide hundreds of valid conversations.
const MAX_INBOX_LEADS = 2000;
const INBOX_PAGE_SIZE = 500;

async function fetchAllInboxLeadRows(
  supabase: SupabaseClient,
  clientId: string,
): Promise<LeadRow[]> {
  const all: LeadRow[] = [];
  let from = 0;

  while (all.length < MAX_INBOX_LEADS) {
    const to = Math.min(from + INBOX_PAGE_SIZE - 1, MAX_INBOX_LEADS - 1);
    const { data, error } = await supabase
      .from("leads")
      .select(LEAD_SELECT)
      .eq("client_id", clientId)
      .order("last_customer_message_at", { ascending: false, nullsFirst: false })
      .range(from, to);

    if (error) throw error;
    const batch = (data ?? []) as LeadRow[];
    all.push(...batch);
    if (batch.length < to - from + 1) break;
    from += INBOX_PAGE_SIZE;
  }

  return filterBillableLeads(all) as LeadRow[];
}

async function fetchLatestConversationByLead(
  supabase: SupabaseClient,
  clientId: string,
  leadIds: string[],
): Promise<
  Map<string, { preview: string | null; created_at: string; channel: Channel; conversation_status: string | null }>
> {
  const latestByLead = new Map<
    string,
    { preview: string | null; created_at: string; channel: Channel; conversation_status: string | null }
  >();
  if (!leadIds.length) return latestByLead;

  const chunkSize = 80;
  for (let i = 0; i < leadIds.length; i += chunkSize) {
    const chunk = leadIds.slice(i, i + chunkSize);
    const { data, error } = await supabase
      .from("conversations")
      .select(CONVERSATIONS_LIST_SELECT)
      .eq("client_id", clientId)
      .in("lead_id", chunk)
      .order("timestamp", { ascending: false, nullsFirst: false })
      .limit(chunk.length * 3);

    if (error) throw error;

    for (const c of data ?? []) {
      const row = c as {
        lead_id: string | null;
        content?: string | null;
        message?: string | null;
        timestamp?: string | null;
        channel: Channel;
        conversation_status?: string | null;
        metadata?: Record<string, unknown> | null;
        direction?: string | null;
      };
      if (!row.lead_id || latestByLead.has(row.lead_id)) continue;

      const conv: ConversationRowInput = {
        id: row.lead_id,
        content: row.content,
        message: row.message,
        timestamp: row.timestamp,
        channel: row.channel,
        metadata: row.metadata ?? null,
        conversation_status: row.conversation_status ?? null,
        direction: row.direction ?? null,
      };

      latestByLead.set(row.lead_id, {
        preview: inboxPreviewFromRow(conv),
        created_at: conversationTimeIso(conv),
        channel: row.channel,
        conversation_status: row.conversation_status ?? null,
      });
    }
  }

  return latestByLead;
}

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
  stage?: string | null;
  status?: string | null;
  message?: string | null;
  follow_up_step?: number | null;
  follow_up_paused?: boolean | null;
  created_at?: string;
};

function resolveLeadListActivity(l: LeadRow, preview: string | null, overrideAt?: string): string {
  const leadCreated = l.created_at ?? new Date().toISOString();
  if (overrideAt) return overrideAt;
  const candidate = l.last_customer_message_at ?? l.last_agent_response_at ?? leadCreated;
  return resolveInboxActivityTimestamp(leadCreated, preview ?? "", candidate);
}

function mapLeadToItem(
  l: LeadRow,
  siteVisitLeadIds: Set<string>,
  overrides?: Partial<InboxListItem>,
): InboxListItem {
  const resolved = l.inbox_status === "resolved";
  const leadCreatedAt = l.created_at ?? new Date().toISOString();
  const preview = overrides?.preview ?? null;
  const stage = l.stage ?? null;
  const status = l.status ?? null;
  const followUpStep =
    typeof l.follow_up_step === "number" && !Number.isNaN(l.follow_up_step)
      ? l.follow_up_step
      : Number(l.follow_up_step ?? 0);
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
    follow_up_step: followUpStep,
    follow_up_paused: Boolean(l.follow_up_paused),
    stage,
    status,
    has_site_visit: leadIsSiteVisitBucket(l.lead_id, stage, status, siteVisitLeadIds),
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

/** N8N previews hydrate client-side in ConversationsClient — skip on SSR for speed. */
const SKIP_SSR_N8N_BACKFILL = true;

export async function fetchInboxList(
  supabase: SupabaseClient,
  clientId: string,
  activeLeadId: string | null,
): Promise<{ team: TeamMember[]; items: InboxListItem[]; resolvedActiveLeadId: string | null }> {
  const [teamRes, allLeadRows, visitRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email, inbox_last_seen_at")
      .eq("client_id", clientId)
      .order("full_name", { ascending: true }),
    fetchAllInboxLeadRows(supabase, clientId),
    supabase.from("site_visits").select("lead_id").eq("client_id", clientId),
  ]);

  const leadIds = allLeadRows.map((l) => l.lead_id);
  const latestByLead = await fetchLatestConversationByLead(supabase, clientId, leadIds);

  const team = (teamRes.data ?? []) as TeamMember[];
  const siteVisitLeadIds = new Set(
    ((visitRes.data ?? []) as Array<{ lead_id?: string | null }>)
      .map((r) => r.lead_id)
      .filter((id): id is string => Boolean(id)),
  );

  let items: InboxListItem[] = allLeadRows.map((l) => {
    const conv = latestByLead.get(l.lead_id);
    const fallbackPreview = String(l.message ?? "").trim() || null;
    const preview = conv?.preview ?? fallbackPreview;
    const resolved =
      (conv?.conversation_status ?? "").toLowerCase() === "resolved" ||
      (l.inbox_status ?? "").toLowerCase() === "resolved";
    return mapLeadToItem(l, siteVisitLeadIds, {
      preview,
      created_at: conv?.created_at ?? resolveLeadListActivity(l, preview),
      channel: conv?.channel ?? l.channel,
      latest_conversation_status: resolved ? "resolved" : conv?.conversation_status ?? null,
    });
  });

  items.sort(compareInboxItems);

  const deepLinkPromise =
    activeLeadId && !items.some((i) => i.lead_id === activeLeadId)
      ? supabase
          .from("leads")
          .select(LEAD_SELECT)
          .eq("client_id", clientId)
          .eq("lead_id", activeLeadId)
          .maybeSingle()
      : Promise.resolve({ data: null });

  const [withPreviews, deepLinkRes] = await Promise.all([
    SKIP_SSR_N8N_BACKFILL ? Promise.resolve(items) : backfillN8nPreviews(items, supabase),
    deepLinkPromise,
  ]);

  items = withPreviews;
  const deep = deepLinkRes.data as LeadRow | null;
  if (deep && !isBrokerFormLead(deep as BrokerFormLeadFields) && !items.some((i) => i.lead_id === deep.lead_id)) {
    items = [mapLeadToItem(deep, siteVisitLeadIds), ...items];
    if (!SKIP_SSR_N8N_BACKFILL) {
      items = await backfillN8nPreviews(items, supabase);
    }
  }

  const resolvedActiveLeadId = activeLeadId ?? items[0]?.lead_id ?? null;
  return { team, items, resolvedActiveLeadId };
}
