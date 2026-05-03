import { NextResponse } from "next/server";
import { assertLeadBelongsToClient, getClientProfileForUser } from "@/lib/inbox/assert-client-lead";
import { loadMergedThreadForLead } from "@/lib/conversations/load-thread";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Merged `conversations` + n8n `messages` thread for one lead (auth + tenant + lead ownership). */
export async function GET(req: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ ok: false }, { status: 500 });

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return NextResponse.json({ ok: false }, { status: 401 });

  const prof = await getClientProfileForUser(supabase, userData.user.id);
  if ("error" in prof) return NextResponse.json({ ok: false, message: prof.error }, { status: prof.status });

  const leadId = new URL(req.url).searchParams.get("leadId")?.trim();
  if (!leadId) return NextResponse.json({ ok: false, message: "leadId required" }, { status: 400 });

  const allowed = await assertLeadBelongsToClient(supabase, prof.clientId, leadId);
  if (!allowed) return NextResponse.json({ ok: false, message: "Lead not found" }, { status: 404 });

  const svc = createServiceRoleClient();
  try {
    const messages = await loadMergedThreadForLead(supabase, svc, prof.clientId, leadId);
    return NextResponse.json({ ok: true, messages });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "thread_failed";
    return NextResponse.json({ ok: false, message: msg }, { status: 500 });
  }
}
