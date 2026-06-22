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
  "id, lead_id, name, phone, email, score, mode, channel, assigned_to_user_id, inbox_status, first_response_due_at, sla_breached_at, last_customer_message_at, last_agent_response_at, stage, status, message, follow_up_step, follow_up_paused, created_at";

const MAX_INBOX_LEADS = 5000;
const INBOX_PAGE_SIZE = 1000;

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

  return all;
}

async function fetchLatestConversationByLead(
  supabase: SupabaseClient,
  clientId: string,
): Promise<
  Map<string, { preview: string | null; created_at: string; channel: Channel; conversation_status: string | null }>
> {
  const latestByLead = new Map<
    string,
    { preview: string | null; created_at: string; channel: Channel; conversation_status: string | null }
  >();
  let from = 0;
  const pageSize = 1000;
  const maxRows = 10_000;

  while (from < maxRows) {
    const { data, error } = await supabase
      .from("conversations")
      .select(CONVERSATIONS_LIST_SELECT)
      .eq("client_id", clientId)
      .order("timestamp", { ascending: false, nullsFirst: false })
      .range(from, from + pageSize - 1);

    if (error) throw error;
    const batch = (data ?? []) as Array<{
      lead_id: string | null;
      content?: string | null;
      message?: string | null;
      timestamp?: string | null;
      channel: Channel;
      conversation_status?: string | null;
      metadata?: Record<string, unknown> | null;
      direction?: string | null;
    }>;
    if (!batch.length) break;

    for (const c of batch) {
      if (!c.lead_id || latestByLead.has(c.lead_id)) continue;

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

      latestByLead.set(c.lead_id, {
        preview: inboxPreviewFromRow(row),
        created_at: conversationTimeIso(row),
        channel: c.channel,
        conversation_status: c.conversation_status ?? null,
      });
    }

    if (batch.length < pageSize) break;
    from += pageSize;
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

export async function fetchInboxList(
  supabase: SupabaseClient,
  clientId: string,
  activeLeadId: string | null,
): Promise<{ team: TeamMember[]; items: InboxListItem[]; resolvedActiveLeadId: string | null }> {
  const [teamRes, allLeadRows, latestByLead, visitRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email, inbox_last_seen_at")
      .eq("client_id", clientId)
      .order("full_name", { ascending: true }),
    fetchAllInboxLeadRows(supabase, clientId),
    fetchLatestConversationByLead(supabase, clientId),
    supabase.from("site_visits").select("lead_id").eq("client_id", clientId),
  ]);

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
    backfillN8nPreviews(items, supabase),
    deepLinkPromise,
  ]);

  items = withPreviews;
  const deep = deepLinkRes.data as LeadRow | null;
  if (deep && !items.some((i) => i.lead_id === deep.lead_id)) {
    items = [mapLeadToItem(deep, siteVisitLeadIds), ...items];
    items = await backfillN8nPreviews(items, supabase);
  }

  const resolvedActiveLeadId = activeLeadId ?? items[0]?.lead_id ?? null;
  return { team, items, resolvedActiveLeadId };
}
