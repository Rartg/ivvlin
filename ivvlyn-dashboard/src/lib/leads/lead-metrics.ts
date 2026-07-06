import type { SupabaseClient } from "@supabase/supabase-js";
import {
  countLeadsByBucket,
  leadIsCold,
  leadIsHot,
  leadIsWarm,
  type LeadBucketInput,
} from "@/lib/dashboard/pipeline-buckets";
import {
  BROKER_FORM_LEAD_CLASSIFY_SELECT,
  filterBillableLeads,
} from "@/lib/leads/broker-form-lead";
import { enrichLeadWithMessageScore } from "@/lib/leads/resolve-lead-score";
import type { MessageRow } from "@/lib/leads/score-from-messages";

const METRICS_SELECT =
  `id, lead_id, score, status, stage, created_at, last_reply_at, bhk_preference, location_preference, budget, follow_up_step, ${BROKER_FORM_LEAD_CLASSIFY_SELECT}` as const;

export type LeadMetricsRow = LeadBucketInput & {
  id?: string;
  created_at?: string | null;
  last_reply_at?: string | null;
  bhk_preference?: string | null;
  location_preference?: string | null;
  budget?: string | null;
  follow_up_step?: number | null;
};

export type LeadMessageContext = {
  inbound: MessageRow[];
  outbound: MessageRow[];
};

export async function fetchMessagesByLeadUuid(
  db: SupabaseClient,
  leadUuids: string[],
): Promise<Map<string, LeadMessageContext>> {
  const map = new Map<string, LeadMessageContext>();
  if (!leadUuids.length) return map;

  const chunkSize = 80;
  for (let i = 0; i < leadUuids.length; i += chunkSize) {
    const chunk = leadUuids.slice(i, i + chunkSize);
    const { data, error } = await db
      .from("messages")
      .select("lead_id, direction, message_body, created_at")
      .in("lead_id", chunk)
      .order("created_at", { ascending: true });

    if (error) throw error;

    for (const row of data ?? []) {
      const lid = String((row as { lead_id?: string }).lead_id ?? "");
      if (!lid) continue;
      const ctx = map.get(lid) ?? { inbound: [], outbound: [] };
      const d = String((row as { direction?: string }).direction ?? "").toLowerCase();
      const msg: MessageRow = {
        direction: (row as { direction?: string }).direction,
        message_body: (row as { message_body?: string | null }).message_body,
        created_at: (row as { created_at?: string | null }).created_at,
      };
      if (d === "inbound" || d === "in") ctx.inbound.push(msg);
      else ctx.outbound.push(msg);
      map.set(lid, ctx);
    }
  }

  return map;
}

function withMessageScore(row: LeadMetricsRow, messages?: LeadMessageContext): LeadMetricsRow {
  const enriched = enrichLeadWithMessageScore({
    ...row,
    inboundMessages: messages?.inbound,
    outboundMessages: messages?.outbound,
  });
  return {
    ...row,
    stage: enriched.stage,
    status: enriched.status,
    score: enriched.score,
    bhk_preference: enriched.bhk_preference ?? row.bhk_preference,
    location_preference: enriched.location_preference ?? row.location_preference,
    budget: enriched.budget ?? row.budget,
    last_reply_at: enriched.last_reply_at ?? row.last_reply_at,
  };
}

/** Recent leads only — for dashboard pipeline (avoids full-table pagination). */
export async function fetchRecentLeadMetricsRows(
  db: SupabaseClient,
  clientId: string,
  since: Date,
  limit = 3000,
): Promise<LeadMetricsRow[]> {
  const { data, error } = await db
    .from("leads")
    .select(METRICS_SELECT)
    .eq("client_id", clientId)
    .gte("created_at", since.toISOString())
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return filterBillableLeads((data ?? []) as LeadMetricsRow[]);
}

/** Paginate through all leads for a client (metrics columns only). */
export async function fetchAllLeadMetricsRows(
  db: SupabaseClient,
  clientId: string,
): Promise<LeadMetricsRow[]> {
  const pageSize = 1000;
  const all: LeadMetricsRow[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await db
      .from("leads")
      .select(METRICS_SELECT)
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .range(from, from + pageSize - 1);

    if (error) throw error;
    const batch = (data ?? []) as LeadMetricsRow[];
    all.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }

  return filterBillableLeads(all);
}

export type LeadAggregateCounts = {
  all: number;
  hot: number;
  warm: number;
  cold: number;
  site_visit: number;
  lost: number;
  new: number;
  qualified: number;
  closed: number;
};

export function computeLeadAggregateCounts(
  rows: LeadMetricsRow[],
  siteVisitLeadIds: Set<string>,
  messageMap?: Map<string, LeadMessageContext>,
): LeadAggregateCounts {
  const scored = rows.map((row) =>
    withMessageScore(row, row.id ? messageMap?.get(row.id) : undefined),
  );
  const bucketCounts = countLeadsByBucket(scored, siteVisitLeadIds);

  return {
    all: rows.length,
    hot: scored.filter(leadIsHot).length,
    warm: scored.filter(leadIsWarm).length,
    cold: scored.filter(leadIsCold).length,
    site_visit: bucketCounts.site_visit,
    lost: scored.filter((l) => String(l.status ?? "").toLowerCase() === "lost").length,
    new: bucketCounts.new,
    qualified: bucketCounts.qualified,
    closed: bucketCounts.closed,
  };
}

export async function fetchScoredLeadMetricsRows(
  db: SupabaseClient,
  clientId: string,
): Promise<LeadMetricsRow[]> {
  const rows = await fetchAllLeadMetricsRows(db, clientId);
  const uuids = rows.map((r) => r.id).filter(Boolean) as string[];
  const messageMap = await fetchMessagesByLeadUuid(db, uuids);
  return rows.map((row) => withMessageScore(row, row.id ? messageMap.get(row.id) : undefined));
}

export async function fetchLeadAggregateCounts(
  db: SupabaseClient,
  clientId: string,
  siteVisitLeadIds: Set<string>,
  options?: { includeMessages?: boolean },
): Promise<LeadAggregateCounts> {
  const rows = await fetchAllLeadMetricsRows(db, clientId);
  if (!options?.includeMessages) {
    return computeLeadAggregateCounts(rows, siteVisitLeadIds);
  }
  const uuids = rows.map((r) => r.id).filter(Boolean) as string[];
  const messageMap = await fetchMessagesByLeadUuid(db, uuids);
  return computeLeadAggregateCounts(rows, siteVisitLeadIds, messageMap);
}

export async function fetchLeadMessageContextMap(
  db: SupabaseClient,
  leadUuids: string[],
): Promise<Map<string, LeadMessageContext>> {
  return fetchMessagesByLeadUuid(db, leadUuids);
}
