import { NextResponse } from "next/server";
import { loadCrmSyncState } from "@/lib/dashboard/crm-sync";
import { getClientProfileForUser } from "@/lib/inbox/assert-client-lead";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ ok: false }, { status: 500 });

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return NextResponse.json({ ok: false }, { status: 401 });

  const prof = await getClientProfileForUser(supabase, userData.user.id);
  if ("error" in prof) return NextResponse.json({ ok: false, message: prof.error }, { status: prof.status });

  const state = await loadCrmSyncState(supabase, prof.clientId, { logClient: createServiceRoleClient() });
  return NextResponse.json(
    { ok: true, ...state },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
