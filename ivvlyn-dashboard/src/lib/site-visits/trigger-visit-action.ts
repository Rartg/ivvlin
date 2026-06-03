export type VisitActionKind = "no_show" | "reschedule" | "complete" | "demo_no_show";

export type VisitActionPayload = {
  action: VisitActionKind;
  visit_id: string;
  lead_id: string;
  scheduled_at?: string;
  send_message?: boolean;
};

export type VisitActionResult = {
  ok: boolean;
  action?: string;
  visit_id?: string;
  lead_id?: string;
  message_sent?: boolean;
  message_preview?: string;
  error?: string;
};

/** POST to n8n visit-action webhook (updates Supabase + optional Vaani WhatsApp). */
export async function triggerVisitAction(payload: VisitActionPayload): Promise<VisitActionResult> {
  const base = (
    process.env.N8N_WEBHOOK_BASE ||
    process.env.N8N_BASE_URL ||
    "https://n8n.ivvlin.com"
  ).replace(/\/$/, "");
  const url = `${base}/webhook/visit-action`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...payload,
      send_message: payload.send_message !== false,
    }),
    cache: "no-store",
  });

  const data = (await res.json().catch(() => ({}))) as VisitActionResult & { message?: string };
  if (!res.ok) {
    return { ok: false, error: data.error || data.message || `Webhook failed (${res.status})` };
  }
  const { ok: _webhookOk, ...rest } = data;
  return { ok: true, ...rest };
}
