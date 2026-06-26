import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getUserWithProfile } from "@/lib/auth/getUser";
import { fetchClientCreditUsage } from "@/lib/dashboard/credit-usage";
import { fetchInboxUnreadCount } from "@/lib/dashboard/live-overview";

export type DashboardShell = {
  clientId: string;
  clientName: string;
  planName: string;
  creditsUsed: number;
  creditsLimit: number;
  totalLeads: number;
  inboxUnread: number;
  extraLeadsThisMonth: number;
  usagePercent: number;
  usageAlert: "none" | "50" | "80" | "100";
};

/** Single auth + tenant lookup for dashboard layout (avoids duplicate round-trips). */
export async function getDashboardShell(): Promise<DashboardShell> {
  const auth = await getUserWithProfile();
  if (!auth || auth.role !== "client") redirect("/login");

  let clientName = auth.fullName?.trim() || "Client";
  const clientId = auth.clientId;
  if (!clientId) redirect("/login");

  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/login");

  const [clientRes, credits, inboxUnread] = await Promise.all([
    supabase.from("clients").select("business_name").eq("id", clientId).maybeSingle(),
    fetchClientCreditUsage(supabase, clientId),
    fetchInboxUnreadCount(supabase, clientId),
  ]);

  const bn = (clientRes.data as { business_name?: string | null } | null)?.business_name;
  if (bn?.trim()) clientName = bn.trim();

  return {
    clientId,
    clientName,
    planName: credits.planName,
    creditsUsed: credits.used,
    creditsLimit: credits.limit,
    totalLeads: credits.totalLeads,
    inboxUnread,
    extraLeadsThisMonth: credits.extraThisMonth,
    usagePercent: credits.pctUsed,
    usageAlert: credits.alertLevel,
  };
}
