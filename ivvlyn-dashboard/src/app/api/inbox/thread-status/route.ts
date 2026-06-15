import { NextResponse } from "next/server";
import { assertLeadBelongsToClient, getClientProfileForUser } from "@/lib/inbox/assert-client-lead";
import { resolveLeadRef } from "@/lib/inbox/resolve-lead-ref";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

/**
 * Set inbox thread open vs resolved — internal only.
 * Updates `leads.inbox_status` and the latest `conversations` row status.
 * Does NOT insert messages or send anything to the lead.
 */
export async function PATCH(req: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ ok: false }, { status: 500 });

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return NextResponse.json({ ok: false }, { status: 401 });

  const prof = await getClientProfileForUser(supabase, userData.user.id);
  if ("error" in prof) return NextResponse.json({ ok: false, message: prof.error }, { status: prof.status });

  const body = (await req.json().catch(() => null)) as { lead_id?: string; status?: string } | null;
  const leadKey = String(body?.lead_id ?? "").trim();
  const statusRaw = String(body?.status ?? "").trim().toLowerCase();
  const conversation_status = statusRaw === "resolved" ? "resolved" : statusRaw === "open" ? "open" : null;

  if (!leadKey || !conversation_status) {
    return NextResponse.json({ ok: false, message: "lead_id and status (open | resolved) required" }, { status: 400 });
  }

  const leadRef = await resolveLeadRef(supabase, prof.clientId, leadKey);
  if (!leadRef) return NextResponse.json({ ok: false, message: "Not found" }, { status: 404 });

  const okLead = await assertLeadBelongsToClient(supabase, prof.clientId, leadRef.textId);
  if (!okLead) return NextResponse.json({ ok: false, message: "Not found" }, { status: 404 });

  const svc = createServiceRoleClient() ?? supabase;
  const now = new Date().toISOString();
  const resolved_at = conversation_status === "resolved" ? now : null;
  const inbox_status = conversation_status === "resolved" ? "resolved" : "open";

  const { data: latest } = await svc
    .from("conversations")
    .select("id")
    .eq("client_id", prof.clientId)
    .eq("lead_id", leadRef.textId)
    .order("timestamp", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const latestId = (latest as { id?: string } | null)?.id;
  if (latestId) {
    const { error } = await svc
      .from("conversations")
      .update({
        conversation_status,
        resolved_at,
        updated_at: now,
      })
      .eq("id", latestId)
      .eq("client_id", prof.clientId);

    if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 500 });
  }

  const { error: leadErr } = await svc
    .from("leads")
    .update({ inbox_status })
    .eq("client_id", prof.clientId)
    .eq("lead_id", leadRef.textId);

  if (leadErr) return NextResponse.json({ ok: false, message: leadErr.message }, { status: 500 });

  return NextResponse.json({
    ok: true,
    conversation_status,
    inbox_status,
    updated_latest_conversation: Boolean(latestId),
  });
}
