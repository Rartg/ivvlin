import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchLeadReports, reportMetricsToCsvRows } from "@/lib/dashboard/lead-reports";

export async function GET(req: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("client_id, role")
    .eq("id", sessionData.session.user.id)
    .maybeSingle();

  const clientId = (profile as { client_id?: string | null } | null)?.client_id;
  const role = (profile as { role?: string | null } | null)?.role;
  if (!clientId || role !== "client") {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const url = new URL(req.url);
  const granularity = url.searchParams.get("granularity") === "weekly" ? "weekly" : "monthly";
  const data = await fetchLeadReports(supabase, clientId);

  const rows = granularity === "weekly" ? data.weekly : data.monthly;
  const csv = reportMetricsToCsvRows(rows, granularity);
  const filename = `ivvlyn-leads-${granularity}-${data.currentPeriodKey}.csv`;

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
