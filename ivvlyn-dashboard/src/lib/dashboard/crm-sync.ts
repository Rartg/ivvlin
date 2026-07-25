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

/** Skipped acknowledgements / broker routes are not failed CRM deliveries. */
function ignoredSyncLog(row: Pick<CrmSyncLogRow, "status" | "error_message">) {
  if (String(row.status ?? "").toLowerCase() === "skipped") return true;
  const error = String(row.error_message ?? "").toLowerCase();
  return /"skipped"\s*:\s*true|"reason"\s*:\s*"(?:ack_only|broker_form_lead)"/.test(error);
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
      // This card is specifically CRM health. Other delivery journals (for
      // example WhatsApp sends) must never reduce its Zoho success rate.
      .ilike("integration", "%zoho%")
      .gte("created_at", since.toISOString())
      .order("created_at", { ascending: false })
      .limit(5000);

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

    // A transient failure followed by a successful retry must not keep lowering
    // health for 30 days. Assess each lead's latest meaningful CRM outcome only.
    const latestByLead = new Map<string, (typeof logs)[number]>();
    for (const log of logs) {
      if (!latestByLead.has(log.lead_id)) latestByLead.set(log.lead_id, log);
    }
    const current = [...latestByLead.values()].filter((l) => !ignoredSyncLog(l));
    total30d = current.length;
    // A persisted Zoho ID is the authoritative current-state confirmation.
    // Older auth/transport logs can remain failed even though a later replay
    // (or a direct upsert) linked the lead successfully.
    ok30d = current.filter((l) =>
      okStatus(l.status) || Boolean(leadById.get(l.lead_id)?.zoho_lead_id),
    ).length;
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
