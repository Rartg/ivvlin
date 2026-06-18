import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import DashboardRealtime from "@/components/dashboard/realtime/DashboardRealtime";
import SiteVisitsClient from "@/components/dashboard/visits/SiteVisitsClient";
import { loadClientSiteVisits } from "@/lib/site-visits/load-client-site-visits";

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
  const allVisits = await loadClientSiteVisits(db, clientId);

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
        <SiteVisitsClient visits={allVisits} />
      </div>
    </>
  );
}
