import type { SupabaseClient } from "@supabase/supabase-js";

export type LeadRef = {
  textId: string;
  uuid: string;
};

function looksLikeUuid(v: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
}

/** Resolve business `leads.lead_id` (e.g. L-790876) or `leads.id` uuid for tenant-scoped tables. */
export async function resolveLeadRef(
  supabase: SupabaseClient,
  clientId: string,
  leadIdOrUuid: string,
): Promise<LeadRef | null> {
  const key = String(leadIdOrUuid ?? "").trim();
  if (!key) return null;

  const { data: byText } = await supabase
    .from("leads")
    .select("id, lead_id")
    .eq("client_id", clientId)
    .eq("lead_id", key)
    .maybeSingle();

  const textRow = byText as { id?: string; lead_id?: string } | null;
  if (textRow?.id && textRow.lead_id) {
    return { textId: textRow.lead_id, uuid: textRow.id };
  }

  if (looksLikeUuid(key)) {
    const { data: byUuid } = await supabase
      .from("leads")
      .select("id, lead_id")
      .eq("client_id", clientId)
      .eq("id", key)
      .maybeSingle();
    const uuidRow = byUuid as { id?: string; lead_id?: string } | null;
    if (uuidRow?.id && uuidRow.lead_id) {
      return { textId: uuidRow.lead_id, uuid: uuidRow.id };
    }
  }

  return null;
}
