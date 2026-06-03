import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchClientCreditUsage } from "@/lib/dashboard/credit-usage";
import { fetchInboxUnreadCount } from "@/lib/dashboard/live-overview";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ ok: false }, { status: 500 });
  }

  const { data: authData } = await supabase.auth.getUser();
  const user = authData.user;
  if (!user) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("client_id, full_name")
    .eq("id", user.id)
    .maybeSingle();

  const prof = profile as { client_id?: string | null; full_name?: string | null } | null;
  const clientId = prof?.client_id ?? null;
  if (!clientId) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  let clientName = prof?.full_name ?? "Client";
  const { data: clientRow } = await supabase
    .from("clients")
    .select("business_name")
    .eq("id", clientId)
    .maybeSingle();
  const bn = (clientRow as { business_name?: string | null } | null)?.business_name;
  if (bn) clientName = bn;

  const [credits, inboxUnread] = await Promise.all([
    fetchClientCreditUsage(supabase, clientId),
    fetchInboxUnreadCount(supabase, clientId),
  ]);

  return NextResponse.json({
    ok: true,
    clientName,
    planName: credits.planName,
    creditsUsed: credits.used,
    creditsLimit: credits.limit,
    totalLeads: credits.totalLeads,
    inboxUnread,
    extraLeadsThisMonth: credits.extraThisMonth,
    usagePercent: credits.pctUsed,
    usageAlert: credits.alertLevel,
  });
}
