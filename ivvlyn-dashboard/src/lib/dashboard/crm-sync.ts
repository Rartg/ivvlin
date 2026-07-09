import { addDays } from "date-fns";
import type { SupabaseClient } from "@supabase/supabase-js";

export type CrmSyncLogRow = {
  id: string;
  lead_id: string;
  lead_name: string | null;
  project_name: string | null;
  zoho_lead_id: string | null;
  integration: string | null;
  event_type: string | null;
  status: string | null;
  error_message: string | null;
  created_at: string;
};

export type CrmSyncRecentLeadRow = {
  id: string;
  lead_id: string;
  name: string | null;
  phone: string | null;
  source: string | null;
  project_name: string | null;
  zoho_lead_id: string | null;
  created_at: string;
};

export type CrmSyncState = {
  successRate: number;
  total30d: number;
  ok30d: number;
  zohoLinkedLeads: number;
  recent: CrmSyncLogRow[];
  recentLeads: CrmSyncRecentLeadRow[];
};

function okStatus(s: string | null | undefined) {
  const x = String(s ?? "").toLowerCase();
  return x === "success" || x === "ok" || x === "completed";
}

type LeadRow = {
  id: string;
  lead_id: string | null;
  name: string | null;
  phone: string | null;
  source: string | null;
  primary_project_name?: string | null;
  property_interest?: string | null;
  zoho_lead_id?: string | null;
  created_at: string;
};

export async function loadCrmSyncState(
  supabase: SupabaseClient,
  clientId: string,
  opts?: { logClient?: SupabaseClient | null },
): Promise<CrmSyncState> {
  const since = addDays(new Date(), -30);
  since.setHours(0, 0, 0, 0);

  const { data: leadRows } = await supabase
    .from("leads")
    .select("id, lead_id, name, phone, source, primary_project_name, property_interest, zoho_lead_id, created_at")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(1000);

  const leads = (leadRows ?? []) as LeadRow[];
  const leadKeys = leads.map((r) => r.lead_id).filter(Boolean) as string[];
  const leadById = new Map(leads.map((r) => [r.lead_id, r]));
  const zohoLinkedLeads = leads.filter((r) => Boolean(r.zoho_lead_id)).length;

  let recent: CrmSyncLogRow[] = [];
  let total30d = 0;
  let ok30d = 0;

  if (leadKeys.length) {
    const logClient = opts?.logClient ?? supabase;
    const { data: logRows } = await logClient
      .from("sync_logs")
      .select("id, lead_id, integration, event_type, status, error_message, created_at, zoho_lead_id")
      .in("lead_id", leadKeys)
      .gte("created_at", since.toISOString())
      .order("created_at", { ascending: false })
      .limit(500);

    const logs = (logRows ?? []) as Array<{
      id: string;
      lead_id: string;
      integration: string | null;
      event_type: string | null;
      status: string | null;
      error_message: string | null;
      created_at: string;
      zoho_lead_id?: string | null;
    }>;

    total30d = logs.length;
    ok30d = logs.filter((l) => okStatus(l.status)).length;
    recent = logs.slice(0, 80).map((l) => {
      const lead = leadById.get(l.lead_id);
      return {
        id: l.id,
        lead_id: l.lead_id,
        lead_name: lead?.name ?? null,
        project_name: lead?.primary_project_name || lead?.property_interest || null,
        zoho_lead_id: l.zoho_lead_id || lead?.zoho_lead_id || null,
        integration: l.integration,
        event_type: l.event_type,
        status: l.status,
        error_message: l.error_message,
        created_at: l.created_at,
      };
    });
  }

  const recentLeads = leads
    .filter((l) => Boolean(l.zoho_lead_id) || String(l.source ?? "").toLowerCase().includes("zoho"))
    .slice(0, 30)
    .map((l) => ({
      id: l.id,
      lead_id: l.lead_id ?? "",
      name: l.name,
      phone: l.phone,
      source: l.source,
      project_name: l.primary_project_name || l.property_interest || null,
      zoho_lead_id: l.zoho_lead_id ?? null,
      created_at: l.created_at,
    }));

  return {
    successRate: total30d > 0 ? Math.round((ok30d / total30d) * 100) : 100,
    total30d,
    ok30d,
    zohoLinkedLeads,
    recent,
    recentLeads,
  };
}
