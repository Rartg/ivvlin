import { NextResponse } from "next/server";
import { addDays } from "date-fns";
import { formatSiteVisitDashboard } from "@/lib/site-visits/ist-time";
import { buildConversationsPath } from "@/lib/conversations/inbox-filter";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getClientProfileForUser } from "@/lib/inbox/assert-client-lead";

export type DashboardNotificationItem = {
  id: string;
  title: string;
  body: string;
  href: string;
  created_at: string;
  kind: "lead" | "sync" | "system" | "visit";
};

/** Recent items for the client portal notification drawer (tenant-scoped). */
export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ ok: false }, { status: 500 });

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return NextResponse.json({ ok: false }, { status: 401 });

  const prof = await getClientProfileForUser(supabase, userData.user.id);
  if ("error" in prof) return NextResponse.json({ ok: false, message: prof.error }, { status: prof.status });

  const clientId = prof.clientId;
  const since = addDays(new Date(), -14);
  const sinceIso = since.toISOString();
  const items: DashboardNotificationItem[] = [];

  const [leadResult, visitResult, recentLeadIdsResult] = await Promise.all([
    supabase
      .from("leads")
      .select("lead_id, name, score, created_at")
      .eq("client_id", clientId)
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(8),
    supabase
      .from("site_visits")
      .select("id, lead_id, project_name, scheduled_at, status, created_at")
      .eq("client_id", clientId)
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(8),
    supabase
      .from("leads")
      .select("lead_id")
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  for (const r of leadResult.data ?? []) {
    const row = r as { lead_id: string; name: string | null; score: number | null; created_at: string };
    items.push({
      id: `lead-${row.lead_id}`,
      title: "New lead captured",
      body: `${row.name ?? "Lead"} · score ${row.score ?? "—"}`,
      href: buildConversationsPath(row.lead_id, "all"),
      created_at: row.created_at,
      kind: "lead",
    });
  }

  const visitLeadIds = [...new Set((visitResult.data ?? []).map((v) => (v as { lead_id: string }).lead_id))];
  const leadKeys = (recentLeadIdsResult.data ?? [])
    .map((x) => (x as { lead_id: string }).lead_id)
    .filter(Boolean);

  const [visitNamesResult, syncResult] = await Promise.all([
    visitLeadIds.length
      ? supabase
          .from("leads")
          .select("lead_id, name")
          .eq("client_id", clientId)
          .in("lead_id", visitLeadIds)
      : Promise.resolve({ data: [] as { lead_id: string; name: string | null }[] }),
    leadKeys.length
      ? supabase
          .from("sync_logs")
          .select("id, lead_id, status, event_type, error_message, created_at")
          .in("lead_id", leadKeys)
          .gte("created_at", sinceIso)
          .order("created_at", { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [] }),
  ]);

  const visitNameByLead = new Map<string, string | null>();
  for (const lr of visitNamesResult.data ?? []) {
    const row = lr as { lead_id: string; name: string | null };
    visitNameByLead.set(row.lead_id, row.name);
  }

  for (const r of visitResult.data ?? []) {
    const row = r as {
      id: string;
      lead_id: string;
      project_name: string | null;
      scheduled_at: string;
      status: string | null;
      created_at: string;
    };
    const when = row.scheduled_at ? formatSiteVisitDashboard(row.scheduled_at) : "TBD";
    items.push({
      id: `visit-${row.id}`,
      title: "Site visit booked",
      body: `${visitNameByLead.get(row.lead_id) ?? row.lead_id} · ${row.project_name ?? "Project"} · ${when}`,
      href: "/dashboard/visits",
      created_at: row.created_at,
      kind: "visit",
    });
  }

  if (leadKeys.length) {
    for (const r of syncResult.data ?? []) {
      const row = r as {
        id: string;
        lead_id: string;
        status: string | null;
        event_type: string | null;
        error_message: string | null;
        created_at: string;
      };
      const ok = String(row.status ?? "").toLowerCase() === "success" || String(row.status ?? "").toLowerCase() === "ok";
      items.push({
        id: `sync-${row.id}`,
        title: ok ? "CRM sync delivered" : "CRM sync needs attention",
        body: `${row.event_type ?? "event"} · ${row.error_message ? row.error_message.slice(0, 80) : "Lead " + row.lead_id}`,
        href: "/dashboard/crm-sync",
        created_at: row.created_at,
        kind: "sync",
      });
    }
  }

  items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  if (items.length === 0) {
    items.push({
      id: "welcome",
      title: "You're all caught up",
      body: "Vaani is logging WhatsApp and Instagram into your inbox in real time.",
      href: "/dashboard/conversations",
      created_at: new Date().toISOString(),
      kind: "system",
    });
  }

  return NextResponse.json(
    { ok: true, items: items.slice(0, 25) },
    { headers: { "Cache-Control": "private, max-age=15" } },
  );
}
