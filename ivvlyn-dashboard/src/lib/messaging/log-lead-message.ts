import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizePhoneDigits, resolveLeadIdByCustomerPhone } from "@/lib/messaging/inbound-customer-message";
import { formatMessageBodyForDisplay, normalizedThreadBodyForDedupe } from "@/lib/messaging/format-message-body";

export type LeadMessageInsert = {
  leadUuid: string;
  message_body: string;
  direction: "inbound" | "outbound";
  sender_type: string;
  provider_message_id?: string | null;
  channel?: string;
  created_at?: string;
};

/** Insert into `public.messages` with provider_message_id dedup when present. */
export async function insertLeadMessage(
  svc: SupabaseClient,
  p: LeadMessageInsert,
): Promise<{ ok: boolean; duplicate?: boolean; id?: string; error?: string }> {
  const body = p.message_body.trim();
  if (!body) return { ok: false, error: "empty_body" };

  const providerId = p.provider_message_id?.trim() || "";
  if (providerId) {
    const { data: existing } = await svc
      .from("messages")
      .select("id")
      .eq("provider_message_id", providerId)
      .maybeSingle();
    if ((existing as { id?: string } | null)?.id) {
      return { ok: true, duplicate: true, id: (existing as { id: string }).id };
    }
  }

  const bodyKey = normalizedThreadBodyForDedupe(body);
  if (bodyKey) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recent } = await svc
      .from("messages")
      .select("id, message_body, created_at")
      .eq("lead_id", p.leadUuid)
      .eq("direction", p.direction)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(24);
    for (const row of recent ?? []) {
      const r = row as { id?: string; message_body?: string | null };
      if (normalizedThreadBodyForDedupe(String(r.message_body ?? "")) === bodyKey) {
        return { ok: true, duplicate: true, id: r.id };
      }
    }
  }

  const { data, error } = await svc
    .from("messages")
    .insert({
      lead_id: p.leadUuid,
      message_body: body,
      direction: p.direction,
      sender_type: p.sender_type,
      provider_message_id: providerId || null,
      channel: p.channel || "whatsapp",
      created_at: p.created_at || new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error) {
    const code = String((error as { code?: string }).code ?? "");
    const msg = String(error.message ?? "");
    if (code === "23505" || msg.includes("messages_lead_provider_uidx")) {
      if (providerId) {
        const { data: existing } = await svc
          .from("messages")
          .select("id")
          .eq("lead_id", p.leadUuid)
          .eq("provider_message_id", providerId)
          .maybeSingle();
        if ((existing as { id?: string } | null)?.id) {
          return { ok: true, duplicate: true, id: (existing as { id: string }).id };
        }
      }
      return { ok: true, duplicate: true };
    }
    return { ok: false, error: error.message };
  }
  return { ok: true, id: (data as { id: string }).id };
}

export async function resolveLeadUuidByPhone(
  svc: SupabaseClient,
  clientId: string,
  phoneRaw: string,
): Promise<{ lead_id: string; lead_uuid: string } | null> {
  const digits = normalizePhoneDigits(phoneRaw);
  if (!digits) return null;

  const textLeadId = await resolveLeadIdByCustomerPhone(svc, clientId, digits);
  if (!textLeadId) return null;

  const { data } = await svc
    .from("leads")
    .select("id, lead_id")
    .eq("client_id", clientId)
    .eq("lead_id", textLeadId)
    .maybeSingle();

  const row = data as { id?: string; lead_id?: string } | null;
  if (!row?.id || !row.lead_id) return null;
  return { lead_id: row.lead_id, lead_uuid: row.id };
}

/** Map Interakt webhook `type` + payload hints to messages row fields. */
export function parseInteraktWebhookMessage(body: Record<string, unknown>): {
  skip: boolean;
  reason?: string;
  phone?: string;
  message_body?: string;
  direction?: "inbound" | "outbound";
  sender_type?: string;
  provider_message_id?: string;
  interakt_type?: string;
  created_at?: string;
} {
  const eventType = String(body.type ?? "").trim();
  const data = (body.data ?? {}) as Record<string, unknown>;
  const customer = (data.customer ?? {}) as Record<string, unknown>;
  const msg = (data.message ?? {}) as Record<string, unknown>;
  const traits = (customer.traits ?? {}) as Record<string, unknown>;

  const clean = (v: unknown) => String(v ?? "").trim();
  const digits = (v: unknown) => clean(v).replace(/\D/g, "");

  let phone = digits(customer.channel_phone_number ?? traits.phone ?? traits.phone_number ?? "");
  if (phone.length === 10) phone = `91${phone}`;

  const template = (msg.template ?? {}) as Record<string, unknown>;
  const templateBody = Array.isArray(template.body)
    ? (template.body as Array<{ text?: string }>).map((b) => b.text ?? "").join(" ")
    : clean(template.body ?? "");

  const text = formatMessageBodyForDisplay(
    clean(
      msg.message ??
        msg.body ??
        msg.text ??
        templateBody ??
        (msg.message_content as string | undefined) ??
        "",
    ),
  );

  const providerId = clean(msg.id ?? msg.message_id ?? "");

  // Delivery/read/failed events usually carry no body — skip quietly.
  if (!text) {
    return { skip: true, reason: "no_text", interakt_type: eventType };
  }

  const inboundTypes = new Set(["message_received"]);
  if (inboundTypes.has(eventType)) {
    return { skip: true, reason: "inbound_logged_by_workflow", interakt_type: eventType };
  }

  const outboundTypes = new Set([
    "message_api_sent",
    "message_sent",
    "message_campaign_sent",
    "agent_message_sent",
    "automation_message_sent",
    "chatbot_message_sent",
  ]);

  let direction: "inbound" | "outbound" = "outbound";
  if (inboundTypes.has(eventType)) direction = "inbound";
  else if (!outboundTypes.has(eventType) && !eventType.includes("sent")) {
    // Unknown type with text — treat as outbound bot unless clearly inbound
    direction = "outbound";
  }

  let sender_type = direction === "inbound" ? "lead" : "interakt_bot";
  if (direction === "outbound") {
    const cb = clean(msg.callback_data ?? msg.callbackData ?? data.callback_data ?? data.callbackData ?? "");
    const meta = JSON.stringify(msg.meta_data ?? msg.meta ?? {}).toLowerCase();
    if (
      cb.toLowerCase().includes("vaani") ||
      cb.toLowerCase().includes("ivvlyn") ||
      meta.includes("vaani") ||
      meta.includes("ivvlyn")
    ) {
      sender_type = "vaani_ai";
    }
    const rawBody = clean(
      msg.message ?? msg.body ?? msg.text ?? templateBody ?? (msg.message_content as string | undefined) ?? "",
    );
    if (sender_type === "interakt_bot" || (rawBody.startsWith("[{") && rawBody.includes('"type"'))) {
      return { skip: true, reason: "outbound_interakt_echo", interakt_type: eventType };
    }
  }

  const createdAt =
    clean(msg.created_at_utc ?? msg.created_at ?? data.created_at_utc ?? data.timestamp) || undefined;

  if (!phone) {
    return { skip: true, reason: "no_phone", interakt_type: eventType };
  }

  return {
    skip: false,
    phone,
    message_body: text,
    direction,
    sender_type,
    provider_message_id: providerId || undefined,
    interakt_type: eventType,
    created_at: createdAt,
  };
}
