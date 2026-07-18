import type { SupabaseClient } from "@supabase/supabase-js";

/** Meta Lead Ads form id for SSP Brokers Form (channel partners). */
export const META_BROKER_FORM_ID = "1545979390490154";

export const BROKER_FORM_PROJECT_NAME = "Brokers Form";
export const BROKER_FORM_SLUG = "brokers-form";

export type BrokerFormLeadFields = {
  primary_project_name?: string | null;
  property_interest?: string | null;
  primary_source?: string | null;
  source?: string | null;
  sources?: string | null;
  project_slug?: string | null;
  form_kind?: string | null;
  form_id?: string | null;
};

/** Columns to select alongside lead rows when classifying broker-form leads in app code. */
export const BROKER_FORM_LEAD_CLASSIFY_SELECT =
  "primary_project_name, property_interest, primary_source, sources" as const;

function normLower(v: unknown): string {
  return String(v ?? "").trim().toLowerCase();
}

function haystack(lead: BrokerFormLeadFields): string {
  return [lead.primary_source, lead.source, lead.sources, lead.project_slug, lead.form_kind, lead.form_id]
    .map(normLower)
    .filter(Boolean)
    .join(" ");
}

function projectHint(lead: BrokerFormLeadFields): string {
  return normLower(lead.primary_project_name) || normLower(lead.property_interest);
}

/** True when the lead came from (or is tagged as) the Meta Brokers Form intake. */
export function isBrokerFormLead(lead: BrokerFormLeadFields): boolean {
  const project = projectHint(lead);
  if (project === "brokers form" || project === BROKER_FORM_SLUG) return true;
  if (/\bbrokers?\s*form\b/.test(project)) return true;

  const hay = haystack(lead);
  if (hay.includes(BROKER_FORM_SLUG) || hay.includes("brokers form")) return true;
  if (hay.includes(META_BROKER_FORM_ID)) return true;
  if (normLower(lead.form_kind) === "brokers") return true;
  if (normLower(lead.form_id) === META_BROKER_FORM_ID) return true;
  if (normLower(lead.project_slug) === BROKER_FORM_SLUG) return true;

  return false;
}

export function filterBillableLeads<T>(rows: T[]): T[] {
  return rows.filter((row) => !isBrokerFormLead(row as BrokerFormLeadFields));
}

type CreditEligibleLead = BrokerFormLeadFields & { id?: string | null };

export async function filterCreditEligibleLeads<T extends CreditEligibleLead>(
  supabase: SupabaseClient,
  rows: T[],
): Promise<T[]> {
  const normal = rows.filter((row) => !isBrokerFormLead(row));
  const brokerIds = rows.filter((row) => isBrokerFormLead(row)).map((row) => String(row.id ?? "").trim()).filter(Boolean);
  if (brokerIds.length === 0) return normal;
  const engaged = new Set<string>();
  for (let i = 0; i < brokerIds.length; i += 100) {
    const { data, error } = await supabase.from("messages").select("lead_id")
      .in("lead_id", brokerIds.slice(i, i + 100)).eq("direction", "outbound").eq("sender_type", "vaani_ai");
    if (error) throw error;
    for (const message of data ?? []) {
      const leadId = String((message as { lead_id?: string | null }).lead_id ?? "").trim();
      if (leadId) engaged.add(leadId);
    }
  }
  return [...normal, ...rows.filter((row) => isBrokerFormLead(row) && engaged.has(String(row.id ?? "")))];
}

export type BillableLeadCountOpts = {
  gte?: string;
  lte?: string;
  lt?: string;
};

/** Count leads that consume dashboard credits (excludes Brokers Form). */
export async function countBillableLeads(
  supabase: SupabaseClient,
  clientId: string,
  opts?: BillableLeadCountOpts,
): Promise<number> {
  const select = `id, ${BROKER_FORM_LEAD_CLASSIFY_SELECT}`;
  const pageSize = 1000;
  let from = 0;
  let total = 0;
  for (;;) {
    let q = supabase.from("leads").select(select).eq("client_id", clientId);
    if (opts?.gte) q = q.gte("created_at", opts.gte);
    if (opts?.lte) q = q.lte("created_at", opts.lte);
    if (opts?.lt) q = q.lt("created_at", opts.lt);
    const { data, error } = await q
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const rows = (data ?? []) as CreditEligibleLead[];
    total += (await filterCreditEligibleLeads(supabase, rows)).length;
    if (rows.length < pageSize) return total;
    from += pageSize;
  }
}
