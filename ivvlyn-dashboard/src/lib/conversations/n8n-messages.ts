import type { SupabaseClient } from "@supabase/supabase-js";
import type { ThreadMessage } from "@/components/dashboard/ConversationThread";
import type { Channel } from "@/lib/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `public.messages.lead_id` is uuid — text keys like `L-384787` break `.in()` with 400. */
export function messageTableLeadUuidKeys(keys: string[]): string[] {
  const out = new Set<string>();
  for (const k of keys) {
    const s = String(k ?? "").trim();
    if (UUID_RE.test(s)) out.add(s);
  }
  return [...out];
}

/** Rows from `public.messages` (n8n Log Inbound / Log Outbound). */
export type N8nMessageRow = {
  id?: string | null;
  lead_id?: string | null;
  message_body?: string | null;
  direction?: string | null;
  created_at?: string | null;
  sender_type?: string | null;
  channel?: string | null;
};

export function n8nMessageToThreadMessage(row: N8nMessageRow, idx: number): ThreadMessage {
  const dir = String(row.direction || "").toLowerCase();
  const direction: "inbound" | "outbound" =
    dir === "outbound" || dir === "out" ? "outbound" : "inbound";
  const st = String(row.sender_type || "").toLowerCase();
  const isAuto = direction === "outbound" && (st === "vaani_ai" || st === "automated");
  const created = row.created_at || new Date().toISOString();
  const body = String(row.message_body || "").trim();
  const id = row.id
    ? String(row.id)
    : `n8n-msg-${created}-${idx}-${body.slice(0, 12)}`;
  return {
    id,
    created_at: created,
    direction,
    message: body || "(empty)",
    is_automated: isAuto,
    channel: ((row.channel as Channel) || "whatsapp") as Channel,
    status: null,
    lifecycle_state: undefined,
  };
}

/** Fetch WhatsApp rows n8n wrote to `messages` for any lead key (text lead_id or uuid id). */
export async function fetchN8nMessagesForLeadKeys(
  svc: SupabaseClient,
  leadKeys: string[],
): Promise<N8nMessageRow[]> {
  const keys = messageTableLeadUuidKeys(leadKeys);
  if (!keys.length) return [];
  const { data, error } = await svc
    .from("messages")
    .select("id, lead_id, message_body, direction, created_at, sender_type, channel")
    .in("lead_id", keys)
    .order("created_at", { ascending: true })
    .limit(250);
  if (error) return [];
  return (data ?? []) as N8nMessageRow[];
}

export function mergeThreadMessagesByTime(a: ThreadMessage[], b: ThreadMessage[]): ThreadMessage[] {
  const seen = new Set<string>();
  const out: ThreadMessage[] = [];
  for (const m of [...a, ...b]) {
    const k = `${m.created_at}|${m.direction}|${m.message.slice(0, 200)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(m);
  }
  out.sort((x, y) => new Date(x.created_at).getTime() - new Date(y.created_at).getTime());
  return out;
}
