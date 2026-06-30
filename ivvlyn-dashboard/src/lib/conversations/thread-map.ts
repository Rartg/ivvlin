import type { Channel } from "@/lib/types";
import { encodeMediaMessage, MEDIA_PREFIX } from "@/lib/messaging/media-message";
import { formatMessageBodyForDisplay } from "@/lib/messaging/format-message-body";

/** Mirrors `ThreadMessage` from ConversationThread without importing client module. */
export type ThreadMessageShape = {
  id: string;
  created_at: string;
  direction: "inbound" | "outbound";
  message: string;
  is_automated: boolean;
  channel: Channel;
  status?: string | null;
  lifecycle_state?: string | null;
};

/** Raw row from rolled-out `public.conversations` (and legacy-compatible aliases). */
export type ConversationRowInput = {
  id: string;
  /** Rolled-out schema */
  content?: string | null;
  timestamp?: string | null;
  /** Legacy columns some DBs still have */
  message?: string | null;
  created_at?: string | null;
  direction?: string | null;
  channel?: string | null;
  sender?: string | null;
  metadata?: Record<string, unknown> | null;
  conversation_status?: string | null;
  status?: string | null;
  lifecycle_state?: string | null;
};

export function conversationBody(row: ConversationRowInput): string {
  const c = row.content ?? row.message;
  const raw = typeof c === "string" ? c : "";
  const m = row.metadata ?? null;
  const mediaType = typeof m?.media_type === "string" ? m.media_type.toLowerCase() : "";
  const mediaUrl = typeof m?.media_url === "string" ? m.media_url.trim() : "";
  const mediaName = typeof m?.media_name === "string" ? m.media_name.trim() : "";
  if ((mediaType === "image" || mediaType === "audio" || mediaType === "video") && mediaUrl) {
    return encodeMediaMessage({
      mediaType,
      url: mediaUrl,
      name: mediaName || "attachment",
    });
  }
  return raw;
}

export function conversationTimeIso(row: ConversationRowInput): string {
  const t = row.timestamp ?? row.created_at;
  return typeof t === "string" ? t : new Date().toISOString();
}

/** Short snippet for inbox list rows (handles media + whitespace). */
export function inboxPreviewText(body: string): string {
  const t = formatMessageBodyForDisplay(body).trim();
  if (!t) return "";
  if (t.startsWith(MEDIA_PREFIX)) return "📎 Media";
  if (t.includes("ivvlyn-media://") || t.includes("![") || /^\[(image|audio|video|document)\]/i.test(t)) {
    return "📎 Media";
  }
  return t.replace(/\s+/g, " ").slice(0, 140);
}

/** Latest customer-visible preview for an inbox row, or null if none. */
export function inboxPreviewFromRow(row: ConversationRowInput): string | null {
  if (isInternalInboxMarker(row)) return null;
  const text = inboxPreviewText(conversationBody(row));
  return text || null;
}

function metaBool(m: Record<string, unknown> | null | undefined, k: string): boolean {
  if (!m || typeof m[k] !== "boolean") return false;
  return m[k] as boolean;
}

/** Internal team action rows — never show in the customer thread. */
export function isInternalInboxMarker(row: ConversationRowInput): boolean {
  const meta = row.metadata ?? null;
  if (metaBool(meta, "inbox_status_marker")) return true;
  const body = conversationBody(row).trim().toLowerCase();
  if (
    body === "thread marked resolved" ||
    body === "thread reopened" ||
    body === "thread marked as resolved"
  ) {
    return metaBool(meta, "system") || meta?.inbox_status_marker === true;
  }
  return false;
}

export function rowToThreadMessage(row: ConversationRowInput): ThreadMessageShape {
  const meta = row.metadata ?? null;
  const dir = row.direction === "inbound" || row.direction === "outbound" ? row.direction : "inbound";
  const channel = (row.channel ?? "whatsapp") as Channel;
  const status =
    (typeof row.conversation_status === "string" ? row.conversation_status : null) ??
    (typeof row.status === "string" ? row.status : null) ??
    undefined;
  const lifecycle =
    (typeof row.lifecycle_state === "string" ? row.lifecycle_state : null) ??
    (typeof meta?.queue_status === "string" ? (meta.queue_status as string) : null) ??
    (typeof meta?.delivery_status === "string" ? (meta.delivery_status as string) : null) ??
    undefined;

  return {
    id: row.id,
    created_at: conversationTimeIso(row),
    direction: dir,
    message: conversationBody(row),
    is_automated: metaBool(meta, "is_automated") || row.sender === "system",
    channel,
    status,
    lifecycle_state: lifecycle ?? undefined,
  };
}
