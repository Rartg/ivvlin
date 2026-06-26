import type { SupabaseClient } from "@supabase/supabase-js";
import { mergeConversationMetadata } from "@/lib/conversations/merge-metadata";
import { mapWaStatusToLifecycle } from "@/lib/messaging/meta-webhook";

/** Compare Meta `from` with DB phone — digits only, optional leading 91 for IN. */
export function normalizePhoneDigits(input: string): string {
  let d = input.replace(/\D/g, "");
  if (d.length === 10) d = `91${d}`;
  if (d.startsWith("0") && d.length > 10) d = d.replace(/^0+/, "");
  return d;
}

export async function conversationIdByWaMessageId(
  svc: SupabaseClient,
  clientId: string,
  waMsgId: string
): Promise<string | null> {
  const { data: byMeta } = await svc
    .from("conversations")
    .select("id")
    .eq("client_id", clientId)
    .filter("metadata->>whatsapp_message_id", "eq", waMsgId)
    .maybeSingle();
  const id1 = (byMeta as { id?: string } | null)?.id;
  if (id1) return id1;
  const { data: byLegacy } = await svc
    .from("conversations")
    .select("id")
    .eq("client_id", clientId)
    .eq("provider_message_id", waMsgId)
    .maybeSingle();
  return (byLegacy as { id?: string } | null)?.id ?? null;
}

export async function fetchLeadMode(
  svc: SupabaseClient,
  clientId: string,
  leadId: string
): Promise<"ai" | "human" | null> {
  const { data } = await svc.from("leads").select("mode").eq("client_id", clientId).eq("lead_id", leadId).maybeSingle();
  const m = (data as { mode?: string } | null)?.mode;
  return m === "human" || m === "ai" ? m : null;
}

export async function resolveLeadIdByCustomerPhone(
  svc: SupabaseClient,
  clientId: string,
  fromDigits: string,
): Promise<string | null> {
  const digits = normalizePhoneDigits(fromDigits);
  if (!digits) return null;

  const variants = new Set<string>([digits, `+${digits}`]);
  if (digits.startsWith("91") && digits.length > 10) {
    variants.add(digits.slice(2));
  } else if (digits.length === 10) {
    variants.add(`91${digits}`);
    variants.add(`+91${digits}`);
  }

  const orExpr = [...variants]
    .filter(Boolean)
    .map((v) => `phone.eq.${v}`)
    .join(",");

  const { data: leadRows } = await svc
    .from("leads")
    .select("lead_id, phone")
    .eq("client_id", clientId)
    .or(orExpr)
    .limit(5);

  const leadsList = (leadRows ?? []) as Array<{ lead_id: string; phone: string | null }>;
  return (
    leadsList.find((l) => l.phone && normalizePhoneDigits(l.phone) === digits)?.lead_id ??
    leadsList[0]?.lead_id ??
    null
  );
}

export type InsertInboundParams = {
  clientId: string;
  leadId: string;
  contactPhone: string;
  whatsappMessageId: string;
  text: string;
  /** Extra metadata merged into row.metadata */
  metadataExtras?: Record<string, unknown>;
};

/**
 * Inserts one inbound WhatsApp conversation row + touches SLA on leads (same behavior as Meta webhook).
 * Caller must ensure idempotency (webhook_idempotency and/or duplicate wa message id check).
 */
export async function insertInboundWhatsAppConversation(
  svc: SupabaseClient,
  p: InsertInboundParams
): Promise<void> {
  const now = new Date().toISOString();
  const mode = await fetchLeadMode(svc, p.clientId, p.leadId);
  const metadata: Record<string, unknown> = {
    whatsapp_message_id: p.whatsappMessageId,
    is_automated: false,
    delivery_status: "delivered",
    ...(mode ? { lead_mode: mode } : {}),
    human_takeover_active: mode === "human",
    ...p.metadataExtras,
  };

  await svc.from("conversations").insert({
    client_id: p.clientId,
    lead_id: p.leadId,
    channel: "whatsapp",
    direction: "inbound",
    content: p.text || "[empty]",
    timestamp: now,
    sender: "customer",
    metadata,
    conversation_status: "open",
    contact_phone: p.contactPhone,
    last_message_at: now,
    updated_at: now,
  });

  const slaMins = 15;
  const dueAt = new Date(Date.now() + slaMins * 60_000).toISOString();
  await svc
    .from("leads")
    .update({
      first_response_due_at: dueAt,
      sla_breached_at: null,
      last_customer_message_at: now,
    })
    .eq("client_id", p.clientId)
    .eq("lead_id", p.leadId);

  // Fallback for environments where read callbacks are delayed/missing:
  // if customer replied, they necessarily saw at least one prior outbound.
  const { data: latestOutbound } = await svc
    .from("conversations")
    .select("id, metadata")
    .eq("client_id", p.clientId)
    .eq("lead_id", p.leadId)
    .eq("direction", "outbound")
    .order("timestamp", { ascending: false })
    .limit(1)
    .maybeSingle();
  const outId = (latestOutbound as { id?: string } | null)?.id;
  if (outId) {
    await applyConversationDeliveryStatus(svc, outId, "read");
  }
}

export async function applyForwardedDeliveryStatus(
  svc: SupabaseClient,
  clientId: string,
  whatsappMessageId: string,
  statusRaw: string
): Promise<{ updated: boolean }> {
  const life = mapWaStatusToLifecycle(statusRaw);
  if (!life) return { updated: false };
  const convId = await conversationIdByWaMessageId(svc, clientId, whatsappMessageId);
  if (!convId) return { updated: false };
  return applyConversationDeliveryStatus(svc, convId, life);
}

function statusRank(v: string | null | undefined): number {
  const s = (v ?? "").toLowerCase();
  if (s === "sent") return 1;
  if (s === "delivered") return 2;
  if (s === "read") return 3;
  if (s === "failed") return 4;
  return 0;
}

export async function applyConversationDeliveryStatus(
  svc: SupabaseClient,
  conversationId: string,
  next: "sent" | "delivered" | "read" | "failed"
): Promise<{ updated: boolean }> {
  const { data: row } = await svc.from("conversations").select("metadata").eq("id", conversationId).maybeSingle();
  const metadata =
    typeof (row as { metadata?: unknown } | null)?.metadata === "object" &&
    (row as { metadata?: unknown } | null)?.metadata !== null &&
    !Array.isArray((row as { metadata?: unknown } | null)?.metadata)
      ? ((row as { metadata: Record<string, unknown> }).metadata as Record<string, unknown>)
      : {};
  const prev =
    typeof metadata.delivery_status === "string"
      ? metadata.delivery_status
      : typeof metadata.queue_status === "string"
        ? metadata.queue_status
        : null;

  const prevRank = statusRank(prev);
  const nextRank = statusRank(next);
  if (prevRank > nextRank) return { updated: false };
  if (prevRank === 4 && nextRank < 4) return { updated: false };

  await mergeConversationMetadata(svc, conversationId, {
    delivery_status: next,
    ...(next !== "failed" ? { queue_status: "sent" } : {}),
    last_delivery_update: new Date().toISOString(),
  });
  return { updated: true };
}
