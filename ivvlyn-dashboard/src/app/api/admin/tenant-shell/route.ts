import { NextResponse } from "next/server";
import { fetchClientCreditUsage } from "@/lib/dashboard/credit-usage";
import { fetchInboxUnreadCount } from "@/lib/dashboard/live-overview";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export async function GET(req: Request) {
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
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  const role = (profile as { role?: string | null } | null)?.role;
  if (role !== "admin") {
    return NextResponse.json({ ok: false }, { status: 403 });
  }

  const clientId = new URL(req.url).searchParams.get("clientId")?.trim();
  if (!clientId) {
    return NextResponse.json({ ok: false, message: "clientId required" }, { status: 400 });
  }

  const db = createServiceRoleClient() ?? supabase;
  const { data: clientRow } = await db
    .from("clients")
    .select("business_name, name")
    .eq("id", clientId)
    .maybeSingle();

  const clientName =
    (clientRow as { business_name?: string | null; name?: string | null } | null)?.business_name ||
    (clientRow as { name?: string | null } | null)?.name ||
    "Client";

  const [credits, inboxUnread] = await Promise.all([
    fetchClientCreditUsage(db, clientId),
    fetchInboxUnreadCount(db, clientId),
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
