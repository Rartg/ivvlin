import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getUserWithProfile } from "@/lib/auth/getUser";

export type DashboardShell = {
  clientId: string;
  clientName: string;
};

/** Single auth + tenant lookup for dashboard layout (avoids duplicate round-trips). */
export async function getDashboardShell(): Promise<DashboardShell> {
  const auth = await getUserWithProfile();
  if (!auth || auth.role !== "client") redirect("/login");

  let clientName = auth.fullName?.trim() || "Client";
  const clientId = auth.clientId;
  if (!clientId) redirect("/login");

  const supabase = await createSupabaseServerClient();
  if (supabase) {
    const { data: clientRow } = await supabase
      .from("clients")
      .select("business_name")
      .eq("id", clientId)
      .maybeSingle();
    const bn = (clientRow as { business_name?: string | null } | null)?.business_name;
    if (bn?.trim()) clientName = bn.trim();
  }

  return { clientId, clientName };
}
