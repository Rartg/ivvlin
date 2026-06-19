import type { SupabaseClient } from "@supabase/supabase-js";
import type { AgentType, Client } from "@/lib/types";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Verified against live `public.clients` — do not add `name`, `plan`, `email`, or `agent_type`. */
export const ADMIN_CLIENT_LIST_SELECT =
  "id, business_name, agent_name, industry, status, city, whatsapp_phone_id, instagram_page_id";

/** Billing / admin table rows — `owner_email` not `email`; no `plan` column on clients. */
export const ADMIN_CLIENT_BILLING_SELECT =
  "id, business_name, owner_email, status, created_at, lead_credit_limit, lead_credits_used, whatsapp_phone_id, instagram_page_id";

/** Credits rollup — same as billing minus created_at / owner_email. */
export const ADMIN_CLIENT_CREDITS_SELECT =
  "id, business_name, status, lead_credit_limit, lead_credits_used, plan_revenue_inr, whatsapp_phone_id, instagram_page_id";

type ClientRow = {
  id: string;
  business_name: string | null;
  agent_name?: string | null;
  industry?: string | null;
  status?: string | null;
  city?: string | null;
  whatsapp_phone_id?: string | null;
  instagram_page_id?: string | null;
  owner_email?: string | null;
  salesperson_phone?: string | null;
};

export function mapAdminClientRow(row: ClientRow): Client {
  return {
    id: row.id,
    created_at: new Date().toISOString(),
    name: row.agent_name?.trim() || row.business_name?.trim() || "Client",
    business_name: row.business_name?.trim() || "Client",
    email: row.owner_email?.trim() || "",
    phone: row.salesperson_phone ?? null,
    industry: row.industry?.trim() || "Real Estate",
    agent_type: "vaani" as AgentType,
    plan: null,
    status: row.status ?? "active",
    city: row.city ?? null,
    whatsapp_phone_id: row.whatsapp_phone_id ?? null,
    whatsapp_access_token: null,
    instagram_page_id: row.instagram_page_id ?? null,
    meta_app_id: null,
    system_prompt: null,
    logo_url: null,
    onboarded_at: null,
    notes: null,
  };
}

export type AdminDataClientMode = "service_role" | "session";

export function adminDataClientMode(): AdminDataClientMode {
  return createServiceRoleClient() ? "service_role" : "session";
}

export async function createAdminDataClient(): Promise<SupabaseClient | null> {
  return createServiceRoleClient() ?? (await createSupabaseServerClient());
}

export async function fetchAdminClients(supabase: SupabaseClient): Promise<Client[]> {
  const { data, error } = await supabase
    .from("clients")
    .select(ADMIN_CLIENT_LIST_SELECT)
    .order("business_name", { ascending: true });

  if (error) {
    console.error("[admin] clients list:", error.message);
    return [];
  }

  return ((data ?? []) as unknown as ClientRow[]).map(mapAdminClientRow);
}

export async function fetchAdminClientById(
  supabase: SupabaseClient,
  clientId: string,
): Promise<Client | null> {
  const { data, error } = await supabase
    .from("clients")
    .select(ADMIN_CLIENT_LIST_SELECT)
    .eq("id", clientId)
    .maybeSingle();

  if (error || !data) {
    console.error("[admin] client lookup:", error?.message ?? "not found");
    return null;
  }

  return mapAdminClientRow(data as unknown as ClientRow);
}
