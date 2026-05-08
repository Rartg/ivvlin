import { addDays } from "date-fns";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import CrmSyncClient, { type CrmSyncLogRow } from "@/components/dashboard/crm/CrmSyncClient";

function okStatus(s: string | null | undefined) {
  const x = String(s ?? "").toLowerCase();
  return x === "success" || x === "ok" || x === "completed";
}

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

  const since = addDays(new Date(), -30);
  since.setHours(0, 0, 0, 0);

  const { data: leadRows } = await supabase
    .from("leads")
    .select("lead_id, zoho_lead_id")
    .eq("client_id", clientId)
    .limit(800);

  const leadKeys = (leadRows ?? [])
    .map((r) => (r as { lead_id: string }).lead_id)
    .filter(Boolean);

  const zohoLinkedLeads = (leadRows ?? []).filter((r) => Boolean((r as { zoho_lead_id?: string | null }).zoho_lead_id))
    .length;

  let recent: CrmSyncLogRow[] = [];
  let total30d = 0;
  let ok30d = 0;

  if (leadKeys.length) {
    const { data: logRows } = await supabase
      .from("sync_logs")
      .select("id, lead_id, integration, event_type, status, error_message, created_at")
      .in("lead_id", leadKeys.slice(0, 400))
      .gte("created_at", since.toISOString())
      .order("created_at", { ascending: false })
      .limit(400);

    const logs = (logRows ?? []) as CrmSyncLogRow[];
    recent = logs.slice(0, 60);
    total30d = logs.length;
    ok30d = logs.filter((l) => okStatus(l.status)).length;
  }

  const successRate = total30d > 0 ? Math.round((ok30d / total30d) * 100) : 100;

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
        successRate={successRate}
        total30d={total30d}
        ok30d={ok30d}
        zohoLinkedLeads={zohoLinkedLeads}
        recent={recent}
      />
    </div>
  );
}
