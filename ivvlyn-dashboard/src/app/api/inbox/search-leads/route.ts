import { NextResponse } from "next/server";
import { getClientProfileForUser } from "@/lib/inbox/assert-client-lead";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { isBrokerFormLead } from "@/lib/leads/broker-form-lead";

/**
 * Deep inbox search over historical conversation text + lead identity fields.
 * Returns lead_ids only (tenant-scoped).
 */
export async function GET(req: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ ok: false }, { status: 500 });

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return NextResponse.json({ ok: false }, { status: 401 });

  const prof = await getClientProfileForUser(supabase, userData.user.id);
  if ("error" in prof) return NextResponse.json({ ok: false, message: prof.error }, { status: prof.status });

  const svc = createServiceRoleClient();
  if (!svc) return NextResponse.json({ ok: false, message: "Service role not configured" }, { status: 503 });

  const url = new URL(req.url);
  const qRaw = url.searchParams.get("q") ?? "";
  const q = qRaw.trim();
  if (q.length < 2) return NextResponse.json({ ok: true, lead_ids: [] });

  const like = `%${q}%`;
  // Leads are stored as digits (for example 919871356626), while users often
  // paste WhatsApp-formatted numbers such as +91 98713 56626.
  const phoneDigits = q.replace(/\D/g, "");
  const out = new Set<string>();

  const { data: convRows } = await svc
    .from("conversations")
    .select("lead_id")
    .eq("client_id", prof.clientId)
    .ilike("content", like)
    .order("timestamp", { ascending: false })
    .limit(400);
  for (const r of convRows ?? []) {
    const id = (r as { lead_id?: string | null }).lead_id;
    if (typeof id === "string" && id.trim()) out.add(id);
  }

  const identityFilters = [`name.ilike.${like}`, `email.ilike.${like}`];
  if (phoneDigits.length >= 3) identityFilters.push(`phone.ilike.%${phoneDigits}%`);
  else identityFilters.push(`phone.ilike.${like}`);

  const { data: leadRows } = await svc
    .from("leads")
    .select("lead_id")
    .eq("client_id", prof.clientId)
    .or(identityFilters.join(","))
    .limit(250);
  for (const r of leadRows ?? []) {
    const id = (r as { lead_id?: string | null }).lead_id;
    if (typeof id === "string" && id.trim()) out.add(id);
  }

  if (out.size) {
    const { data: classifyRows } = await svc
      .from("leads")
      .select("lead_id, primary_project_name, property_interest, primary_source, sources")
      .eq("client_id", prof.clientId)
      .in("lead_id", [...out]);
    for (const r of classifyRows ?? []) {
      const row = r as {
        lead_id?: string | null;
        primary_project_name?: string | null;
        property_interest?: string | null;
        primary_source?: string | null;
        sources?: string | null;
      };
      if (row.lead_id && isBrokerFormLead(row)) out.delete(row.lead_id);
    }
  }

  return NextResponse.json({ ok: true, lead_ids: [...out] });
}
