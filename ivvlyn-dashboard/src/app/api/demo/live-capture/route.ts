import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

type CaptureMode = "meta_form" | "ctwa_click";

type CaptureBody = {
  mode?: CaptureMode;
  client_id?: string;
  source?: string;
  full_name?: string;
  phone_number?: string;
  email?: string;
  project?: string;
  budget?: string;
  purpose?: string;
  site_visit_plan?: string;
  message_text?: string;
  whatsapp_number?: string;
};

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function guessClientId(bodyClientId?: string): string | null {
  const fromBody = String(bodyClientId || "").trim();
  if (fromBody) return fromBody;
  const fromEnv = String(process.env.SSP_CLIENT_ID || process.env.CLIENT_ID || "").trim();
  return fromEnv || null;
}

function resolveDemoWebhookUrl(): string {
  const explicit = String(process.env.DEMO_VAANI_WEBHOOK_URL || "").trim();
  if (explicit) return explicit;
  const base = String(process.env.N8N_BASE_URL || "").trim().replace(/\/+$/, "");
  if (!base) return "";
  // Workflow contains a Webhook node with path "lead-capture".
  return `${base}/webhook/lead-capture`;
}

async function resolveClientIdFromSession(
  svc: NonNullable<ReturnType<typeof createServiceRoleClient>>,
): Promise<string | null> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const validUrl =
    typeof supabaseUrl === "string" &&
    (supabaseUrl.startsWith("http://") || supabaseUrl.startsWith("https://"));
  if (!validUrl || !supabaseAnonKey) return null;

  const cookieStore = await cookies();
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll().map(({ name, value }) => ({ name, value }));
      },
      setAll() {
        // Not needed for read-only session lookup in this API route.
      },
    },
  });

  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) return null;

  const { data: profile } = await svc.from("profiles").select("client_id").eq("id", userId).maybeSingle();
  return ((profile as { client_id?: string | null } | null)?.client_id ?? null) || null;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}

export async function POST(req: Request) {
  let body: CaptureBody = {};
  try {
    body = (await req.json()) as CaptureBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400, headers: corsHeaders() });
  }

  const svc = createServiceRoleClient();
  const mode: CaptureMode = body.mode === "ctwa_click" ? "ctwa_click" : "meta_form";
  const clientId = guessClientId(body.client_id) || (svc ? await resolveClientIdFromSession(svc) : null);
  if (!clientId) {
    return NextResponse.json(
      { ok: false, error: "Missing client_id (provide in body, env, or login with a client account)." },
      { status: 400, headers: corsHeaders() },
    );
  }

  const fullName = String(body.full_name || "").trim();
  const phoneRaw = String(body.phone_number || "").trim();
  const phoneDigits = normalizePhone(phoneRaw);
  if (!phoneDigits) {
    return NextResponse.json({ ok: false, error: "Phone number is required." }, { status: 400, headers: corsHeaders() });
  }

  const email = String(body.email || "").trim() || null;
  const project = String(body.project || "").trim() || null;
  const budget = String(body.budget || "").trim() || null;
  const purpose = String(body.purpose || "").trim() || null;
  const siteVisitPlan = String(body.site_visit_plan || "").trim() || null;
  const messageText = String(body.message_text || "").trim();
  const source = String(body.source || "").trim() || (mode === "ctwa_click" ? "ctwa_whatsapp_demo" : "meta_ads_demo");
  const nowIso = new Date().toISOString();
  const leadId = `demo-${phoneDigits}-${Date.now()}`;

  const inboundContent =
    messageText ||
    [
      `Lead captured from ${mode === "meta_form" ? "Meta form" : "Click-to-WhatsApp ad"}.`,
      project ? `Project: ${project}` : null,
      budget ? `Budget: ${budget}` : null,
      purpose ? `Purpose: ${purpose}` : null,
      siteVisitPlan ? `Site visit: ${siteVisitPlan}` : null,
    ]
      .filter(Boolean)
      .join(" ");

  // Pure Meta-like simulation: forward only to Workflow 1 webhook.
  // Workflow handles dedupe, lead creation, mail, and outbound WhatsApp.
  const webhookUrl = resolveDemoWebhookUrl();
  let webhookForwarded = false;
  let webhookError: string | null = null;
  if (webhookUrl) {
    try {
      const fwRes = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "demo_capture",
          action: "lead_capture",
          mode,
          client_id: clientId,
          lead_id: leadId,
          name: fullName,
          full_name: fullName,
          phone_number: phoneDigits,
          phone: phoneDigits,
          email,
          text: inboundContent,
          message: inboundContent,
          channel: "whatsapp",
          project,
          property_interest: project,
          primary_project_name: project,
          budget,
          extracted_budget: budget,
          purpose,
          site_visit_plan: siteVisitPlan,
          message_text: inboundContent,
          message_body: inboundContent,
          source,
          timestamp: nowIso,
          extra: {
            name: fullName,
            email,
            project,
            budget,
            purpose,
            site_visit_plan: siteVisitPlan,
          },
        }),
      });
      webhookForwarded = fwRes.ok;
      if (!fwRes.ok) {
        const bodyText = await fwRes.text().catch(() => "");
        webhookError = `status_${fwRes.status}${bodyText ? `: ${bodyText.slice(0, 220)}` : ""}`;
      }
    } catch (err) {
      webhookForwarded = false;
      webhookError = err instanceof Error ? err.message : "webhook_forward_failed";
    }
  }

  const waNumber = String(body.whatsapp_number || process.env.SSP_SALESPERSON_PHONE || "").replace(/\D/g, "");
  const waText = encodeURIComponent(
    messageText || `Hi, I am interested in ${project || "your project"}. Please share brochure and site visit details.`,
  );
  const waUrl = waNumber ? `https://wa.me/${waNumber}?text=${waText}` : null;

  return NextResponse.json(
    {
      ok: true,
      client_id: clientId,
      lead_id: leadId,
      phone_number: phoneDigits,
      source,
      whatsapp_url: waUrl,
      webhook_forwarded: webhookForwarded,
      webhook_url: webhookUrl || null,
      webhook_error: webhookError,
      mode: "webhook_only",
    },
    { headers: corsHeaders() },
  );
}
