import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import DashboardRealtime from "@/components/dashboard/realtime/DashboardRealtime";
import SiteVisitsClient, { type SiteVisitRow } from "@/components/dashboard/visits/SiteVisitsClient";

export default async function VisitsPage() {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return (
      <div className="p-8 text-white">
        <h1 className="text-[20px] font-medium">Site visits</h1>
        <p className="mt-2 text-[13px] text-[#737373]">Configure Supabase env vars to load real data.</p>
      </div>
    );
  }

  const { data: authData } = await supabase.auth.getUser();
  const user = authData.user;
  if (!user) {
    return (
      <div className="p-8 text-white">
        <h1 className="text-[20px] font-medium">Site visits</h1>
        <p className="mt-2 text-[13px] text-[#737373]">Please sign in again.</p>
      </div>
    );
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("client_id")
    .eq("id", user.id)
    .maybeSingle();

  const clientId = (profile as { client_id?: string | null } | null)?.client_id ?? null;
  if (!clientId) {
    return (
      <div className="p-8 text-white">
        <h1 className="text-[20px] font-medium">Site visits</h1>
        <p className="mt-2 text-[13px] text-[#737373]">No client linked to this account.</p>
      </div>
    );
  }

  const db = createServiceRoleClient() ?? supabase;

  const { data: visitsRows } = await db
    .from("site_visits")
    .select(
      "id, lead_id, project_name, scheduled_at, status, maps_link, created_at, completed_at, lead_rating, feedback, reschedule_count"
    )
    .eq("client_id", clientId)
    .order("scheduled_at", { ascending: false })
    .limit(800);

  const { data: leadMini } = await db
    .from("leads")
    .select("lead_id, name, phone")
    .eq("client_id", clientId)
    .limit(8000);

  const nameByLead = new Map<string, { name: string | null; phone: string | null }>();
  for (const r of leadMini ?? []) {
    const row = r as { lead_id: string; name: string | null; phone: string | null };
    nameByLead.set(row.lead_id, { name: row.name, phone: row.phone });
  }

  const visits: SiteVisitRow[] = (visitsRows ?? []).map((raw) => {
    const v = raw as {
      id: string;
      lead_id: string;
      project_name: string | null;
      scheduled_at: string;
      status: string | null;
      maps_link: string | null;
      created_at: string;
      completed_at: string | null;
      lead_rating: number | null;
      reschedule_count: number | null;
    };
    const meta = nameByLead.get(v.lead_id);
    return {
      id: v.id,
      lead_id: v.lead_id,
      lead_name: meta?.name ?? null,
      lead_phone: meta?.phone ?? null,
      project_name: v.project_name,
      scheduled_at: v.scheduled_at,
      status: v.status,
      maps_link: v.maps_link,
      created_at: v.created_at,
      completed_at: v.completed_at,
      lead_rating: v.lead_rating,
      reschedule_count: v.reschedule_count,
    };
  });

  return (
    <>
      <DashboardRealtime clientId={clientId} />
      <div className="p-3 pt-2 text-white sm:p-8">
        <div className="mb-5 sm:mb-8">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-400/80">Pipeline</p>
          <h1 className="mt-2 text-[20px] font-semibold tracking-tight sm:text-[24px]">Site visits</h1>
          <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-[#a3a3a3]">
            Live visits scheduled through automation — same data your team sees in Supabase.
          </p>
        </div>
        <SiteVisitsClient visits={visits} />
      </div>
    </>
  );
}
