import { NextResponse } from "next/server";
import { assertInternalIngestSecret } from "@/lib/messaging/assert-internal-ingest";
import { parseFirstMetaWhatsAppPayload } from "@/lib/messaging/meta-webhook";
import { normalizePhoneDigits, resolveLeadIdByCustomerPhone } from "@/lib/messaging/inbound-customer-message";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export type WhatsAppInboundRoute =
  | "incoming_reply"
  | "lead_capture"
  | "status_only"
  | "ignored";

async function resolveClientId(
  svc: NonNullable<ReturnType<typeof createServiceRoleClient>>,
  rec: Record<string, unknown>
): Promise<string | null> {
  const direct = typeof rec.client_id === "string" ? rec.client_id.trim() : "";
  if (direct) {
    const { data: row } = await svc.from("clients").select("id").eq("id", direct).maybeSingle();
    return (row as { id?: string } | null)?.id ?? null;
  }
  const phoneId = typeof rec.whatsapp_phone_id === "string" ? rec.whatsapp_phone_id.trim() : "";
  if (!phoneId) return null;
  const { data: clientRow } = await svc
    .from("clients")
    .select("id")
    .eq("whatsapp_phone_id", phoneId)
    .eq("whatsapp_enabled", true)
    .maybeSingle();
  return (clientRow as { id?: string } | null)?.id ?? null;
}

/**
 * Read-only routing hint for n8n Workflow 0 (Meta front door).
 * Uses the same phone normalization + lead resolution as `/api/webhooks/meta` and internal ingest.
 *
 * POST JSON (either raw Meta webhook body, or flat fields):
 *
 * Meta shape: full `{ "object": "whatsapp_business_account", "entry": [...] }`
 *
 * Flat message:
 * `{ "whatsapp_phone_id": "<Meta id>", "customer_phone": "+91...", "event_kind": "message" }`
 *
 * Flat status:
 * `{ "whatsapp_phone_id": "<Meta id>", "event_kind": "status" }`
 */
export async function POST(req: Request) {
  const deny = assertInternalIngestSecret(req);
  if (deny) return deny;

  const svc = createServiceRoleClient();
  if (!svc) {
    return NextResponse.json({ ok: false, message: "Service role not configured" }, { status: 503 });
  }

  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid JSON" }, { status: 400 });
  }

  const rec = body as Record<string, unknown>;
  const isMetaShape =
    rec.object === "whatsapp_business_account" && Array.isArray(rec.entry as unknown[] | undefined);

  let phone_number_id: string | null = null;
  let customer_from: string | null = null;
  let wa_message_id: string | null = null;
  let event_kind: "message" | "status" | "unknown" = "unknown";
  let profile_name: string | null = null;
  let message_text: string | null = null;
  let status_raw: string | null = null;
  let timestamp: string | null = null;

  if (isMetaShape) {
    const parsed = parseFirstMetaWhatsAppPayload(body);
    if (parsed.kind === "none") {
      const res = {
        ok: true as const,
        route: "ignored" as WhatsAppInboundRoute,
        reason: "no_messages_or_statuses",
      };
      return NextResponse.json(res);
    }
    phone_number_id = parsed.phone_number_id;
    if (parsed.kind === "message") {
      event_kind = "message";
      customer_from = parsed.from;
      wa_message_id = parsed.wa_message_id;
      profile_name = parsed.profile_name;
      message_text = parsed.text;
      timestamp = parsed.timestamp;
    } else {
      event_kind = "status";
      wa_message_id = parsed.wa_message_id;
      status_raw = parsed.status;
    }
  } else {
    const ek = typeof rec.event_kind === "string" ? rec.event_kind.toLowerCase() : "";
    if (ek === "status" || rec.event === "status") {
      event_kind = "status";
    } else if (ek === "message" || !ek) {
      event_kind = "message";
    }
    phone_number_id =
      typeof rec.whatsapp_phone_id === "string"
        ? rec.whatsapp_phone_id.trim()
        : typeof rec.phone_number_id === "string"
          ? rec.phone_number_id.trim()
          : null;
    const phoneRaw =
      typeof rec.customer_phone === "string"
        ? rec.customer_phone
        : typeof rec.from === "string"
          ? rec.from
          : "";
    customer_from = phoneRaw.trim() || null;
    wa_message_id =
      typeof rec.whatsapp_message_id === "string"
        ? rec.whatsapp_message_id.trim()
        : typeof rec.wamid === "string"
          ? rec.wamid.trim()
          : null;
    profile_name = typeof rec.profile_name === "string" ? rec.profile_name : null;
    message_text = typeof rec.text === "string" ? rec.text : null;
    timestamp = typeof rec.timestamp === "string" ? rec.timestamp : null;
    status_raw = typeof rec.status === "string" ? rec.status : null;
  }

  if (!phone_number_id) {
    return NextResponse.json(
      {
        ok: false,
        code: "client_not_resolved",
        message: "Could not read phone_number_id / whatsapp_phone_id",
        hint: "Pass raw Meta body or flat `whatsapp_phone_id`.",
      },
      { status: 400 }
    );
  }

  const resolveRec: Record<string, unknown> = { whatsapp_phone_id: phone_number_id };
  const clientId = await resolveClientId(svc, resolveRec);
  if (!clientId) {
    return NextResponse.json(
      {
        ok: false,
        code: "client_not_resolved",
        message: "No enabled client for this WhatsApp phone id",
        hint: "Set `clients.whatsapp_phone_id` to Meta phone_number_id.",
      },
      { status: 400 }
    );
  }

  if (event_kind === "status") {
    const res = {
      ok: true as const,
      route: "status_only" as WhatsAppInboundRoute,
      client_id: clientId,
      phone_number_id,
      whatsapp_message_id: wa_message_id,
      status: status_raw,
      hint: "Route to status handling only; do not run Lead Capture or duplicate-lead branches.",
    };
    return NextResponse.json(res);
  }

  if (!customer_from) {
    return NextResponse.json(
      {
        ok: false,
        message: "customer phone (from) required for message routing",
        hint: "Meta message payloads include `messages[0].from`.",
      },
      { status: 400 }
    );
  }

  const phone_digits = normalizePhoneDigits(customer_from);
  const lead_id = await resolveLeadIdByCustomerPhone(svc, clientId, phone_digits);
  const route: WhatsAppInboundRoute = lead_id ? "incoming_reply" : "lead_capture";

  return NextResponse.json({
    ok: true,
    route,
    client_id: clientId,
    phone_number_id,
    phone_digits_normalized: phone_digits,
    lead_id,
    profile_name,
    message_text,
    whatsapp_message_id: wa_message_id,
    timestamp,
    hint:
      route === "incoming_reply"
        ? "Existing CRM lead: execute Workflow 3 Incoming Reply only. Do not treat as duplicate submission."
        : "No lead row for this normalized phone: Workflow 1 Lead Capture.",
  });
}
