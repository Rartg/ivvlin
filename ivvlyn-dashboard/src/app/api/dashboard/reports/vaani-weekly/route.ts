import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { aggregateVaaniWeeklyReport } from "@/lib/reports/aggregate-vaani-monthly";
import { istWeekBuckets } from "@/lib/dashboard/billing-cycle";

export async function GET(req: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, message: "Supabase not configured" }, { status: 503 });
  }

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("client_id, role")
    .eq("id", sessionData.session.user.id)
    .maybeSingle();

  const clientId = (profile as { client_id?: string | null } | null)?.client_id;
  const role = (profile as { role?: string | null } | null)?.role;
  if (!clientId || role !== "client") {
    return NextResponse.json({ ok: false, message: "Forbidden" }, { status: 403 });
  }

  const url = new URL(req.url);
  const weekParam = url.searchParams.get("week");
  const buckets = istWeekBuckets(12);
  const weekKey =
    weekParam && buckets.some((b) => b.weekKey === weekParam)
      ? weekParam
      : buckets[buckets.length - 1]?.weekKey ?? "";

  const report = await aggregateVaaniWeeklyReport(supabase, clientId, weekKey);
  return NextResponse.json({ ok: true, report });
}
