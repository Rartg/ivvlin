import { loadCrmSyncState } from "@/lib/dashboard/crm-sync";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import CrmSyncClient from "@/components/dashboard/crm/CrmSyncClient";

export default async function CrmSyncPage() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return (
      <div className="p-8 text-white">
        <h1 className="text-[20px] font-medium">CRM sync</h1>
        <p className="mt-2 text-[13px] text-[#737373]">Configure Supabase env vars.</p>
      </div>
    );
  }

  const { data: authData } = await supabase.auth.getUser();
  const user = authData.user;
  if (!user) {
    return (
      <div className="p-8 text-white">
        <h1 className="text-[20px] font-medium">CRM sync</h1>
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
        <h1 className="text-[20px] font-medium">CRM sync</h1>
        <p className="mt-2 text-[13px] text-[#737373]">No client linked to this account.</p>
      </div>
    );
  }

  const state = await loadCrmSyncState(supabase, clientId, { logClient: createServiceRoleClient() });

  return (
    <div className="p-3 pt-2 text-white sm:p-8">
      <div className="mb-5 sm:mb-8">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-400/80">Integrations</p>
        <h1 className="mt-2 text-[20px] font-semibold tracking-tight sm:text-[24px]">CRM sync</h1>
        <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-[#a3a3a3]">
          Zoho and workflow events scoped to your workspace — built for demos that need to feel production-grade.
        </p>
      </div>
      <CrmSyncClient
        clientId={clientId}
        initialState={state}
      />
    </div>
  );
}
