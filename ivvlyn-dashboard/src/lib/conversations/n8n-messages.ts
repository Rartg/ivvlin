import type { SupabaseClient } from "@supabase/supabase-js";
import type { ThreadMessage } from "@/components/dashboard/ConversationThread";
import { inboxPreviewText } from "@/lib/conversations/thread-map";
import type { Channel } from "@/lib/types";
import { isInboxNoiseMessage, pickInboxSurfaceFromMessages } from "@/lib/inbox/inbox-surface-message";
import {
  dedupeInteraktTemplateEchoes,
  formatMessageBodyForDisplay,
  isInteraktBotEchoRow,
  normalizedThreadBodyForDedupe,
} from "@/lib/messaging/format-message-body";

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

/** Short label for outbound bubbles (Vaani vs Interakt chatbot vs agent). */
export function messageSenderLabel(
  senderType: string | null | undefined,
  direction: "inbound" | "outbound",
): string | null {
  if (direction === "inbound") return null;
  const st = String(senderType || "").toLowerCase();
  if (st === "vaani_ai" || st === "automated") return "Vaani";
  if (st === "follow_up") return "Follow-up";
  if (st === "interakt_bot" || st === "chatbot" || st === "bot" || st === "automation") return "Template";
  if (st === "agent" || st === "human" || st === "vaani_human") return "Agent";
  return null;
}

export function n8nMessageToThreadMessage(row: N8nMessageRow, idx: number): ThreadMessage | null {
  if (isInteraktBotEchoRow(row)) return null;
  const dir = String(row.direction || "").toLowerCase();
  const direction: "inbound" | "outbound" =
    dir === "outbound" || dir === "out" ? "outbound" : "inbound";
  const st = String(row.sender_type || "").toLowerCase();
  const isAuto =
    direction === "outbound" &&
    (st === "vaani_ai" ||
      st === "automated" ||
      st === "follow_up" ||
      st === "interakt_bot" ||
      st === "chatbot" ||
      st === "bot");
  const created = row.created_at || new Date().toISOString();
  const body = formatMessageBodyForDisplay(String(row.message_body || "").trim());
  if (isInboxNoiseMessage(body)) return null;
  const id = row.id
    ? String(row.id)
    : `n8n-msg-${created}-${idx}-${body.slice(0, 12)}`;
  return {
    id,
    created_at: created,
    direction,
    message: body || "(empty)",
    is_automated: isAuto,
    sender_type: row.sender_type ?? null,
    channel: ((row.channel as Channel) || "whatsapp") as Channel,
    status: null,
    lifecycle_state: undefined,
  };
}

const THREAD_MESSAGE_LIMIT = 300;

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
    .order("created_at", { ascending: false })
    .limit(THREAD_MESSAGE_LIMIT);
  if (error) return [];
  const rows = dedupeInteraktTemplateEchoes((data ?? []) as N8nMessageRow[]);
  return dedupeMessageRows(rows).reverse();
}

/** Collapse duplicate rows already stored in `messages` (e.g. Interakt webhook + Log Inbound). */
export function dedupeMessageRows<T extends N8nMessageRow>(rows: T[]): T[] {
  const out: T[] = [];
  for (const row of rows) {
    const bodyKey = normalizedThreadBodyForDedupe(String(row.message_body ?? ""));
    const dir = String(row.direction ?? "").toLowerCase();
    const t = new Date(row.created_at || 0).getTime();
    const dupe = out.some((prev) => isNearDuplicateMessageRow(prev, row, bodyKey, dir, t));
    if (!dupe) out.push(row);
  }
  return out;
}

function isNearDuplicateMessageRow(
  prev: N8nMessageRow,
  row: N8nMessageRow,
  bodyKey: string,
  dir: string,
  t: number,
): boolean {
  const prevDir = String(prev.direction ?? "").toLowerCase();
  if (prevDir !== dir) return false;
  const prevKey = normalizedThreadBodyForDedupe(String(prev.message_body ?? ""));
  if (!bodyKey || bodyKey !== prevKey) return false;
  const pt = new Date(prev.created_at || 0).getTime();
  if (!Number.isFinite(pt) || !Number.isFinite(t)) return true;
  return Math.abs(pt - t) <= 24 * 60 * 60 * 1000;
}

export type LatestN8nPreview = { preview: string; created_at: string };

/** Latest n8n message snippet per text lead_id (batched `.in()` — avoids N+1 per uuid). */
export async function fetchLatestN8nPreviewsByLeadUuid(
  db: SupabaseClient,
  pairs: Array<{ uuid: string; textLeadId: string; leadCreatedAt?: string }>,
): Promise<Map<string, LatestN8nPreview>> {
  const validPairs = pairs.filter((p) => UUID_RE.test(p.uuid.trim()));
  if (!validPairs.length) return new Map();

  const uuidToText = new Map(validPairs.map((p) => [p.uuid.trim(), p.textLeadId]));
  const uuidToCreated = new Map(validPairs.map((p) => [p.uuid.trim(), p.leadCreatedAt]));
  const uuids = [...uuidToText.keys()];
  const out = new Map<string, LatestN8nPreview>();

  const chunkSize = 80;
  for (let i = 0; i < uuids.length; i += chunkSize) {
    const chunk = uuids.slice(i, i + chunkSize);
    const { data, error } = await db
      .from("messages")
      .select("lead_id, message_body, created_at, direction")
      .in("lead_id", chunk)
      .order("created_at", { ascending: false })
      .limit(chunk.length * 12);

    if (error || !data?.length) continue;

    const rowsByUuid = new Map<string, N8nMessageRow[]>();
    for (const row of data as N8nMessageRow[]) {
      const lid = String(row.lead_id ?? "").trim();
      if (!lid) continue;
      const bucket = rowsByUuid.get(lid) ?? [];
      if (bucket.length < 12) bucket.push(row);
      rowsByUuid.set(lid, bucket);
    }

    for (const uuid of chunk) {
      const textLeadId = uuidToText.get(uuid);
      if (!textLeadId) continue;
      const rows = rowsByUuid.get(uuid);
      if (!rows?.length) continue;

      const leadCreatedAt = uuidToCreated.get(uuid);
      const surface = pickInboxSurfaceFromMessages(
        rows,
        leadCreatedAt || rows[rows.length - 1]?.created_at || "",
      );
      if (!surface?.preview) continue;

      const existing = out.get(textLeadId);
      if (!existing || new Date(surface.last_activity_at).getTime() > new Date(existing.created_at).getTime()) {
        out.set(textLeadId, { preview: surface.preview, created_at: surface.last_activity_at });
      }
    }
  }

  return out;
}

export function mergeThreadMessagesByTime(a: ThreadMessage[], b: ThreadMessage[]): ThreadMessage[] {
  const out: ThreadMessage[] = [];
  for (const m of [...a, ...b]) {
    if (out.some((prev) => isNearDuplicateThreadMessage(prev, m))) continue;
    out.push(m);
  }
  out.sort((x, y) => new Date(x.created_at).getTime() - new Date(y.created_at).getTime());
  return out;
}

export function isNearDuplicateThreadMessage(a: ThreadMessage, b: ThreadMessage): boolean {
  if (a.direction !== b.direction) return false;
  const ak = normalizedThreadBodyForDedupe(a.message);
  const bk = normalizedThreadBodyForDedupe(b.message);
  if (!ak || ak !== bk) return false;
  const at = new Date(a.created_at || 0).getTime();
  const bt = new Date(b.created_at || 0).getTime();
  if (!Number.isFinite(at) || !Number.isFinite(bt)) return true;
  return Math.abs(at - bt) <= 24 * 60 * 60 * 1000;
}
