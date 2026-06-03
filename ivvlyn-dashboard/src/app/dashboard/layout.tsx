import type { ReactNode } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireClient } from "@/lib/auth/requireClient";
import DashboardShellClient from "@/components/layout/DashboardShellClient";
import DashboardRealtime from "@/components/dashboard/realtime/DashboardRealtime";
import { fetchClientCreditUsage } from "@/lib/dashboard/credit-usage";
import { fetchInboxUnreadCount } from "@/lib/dashboard/live-overview";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  await requireClient();
  const supabase = await createSupabaseServerClient();
  let clientName = "Demo Client";
  let clientId: string | null = null;
  let creditsUsed = 0;
  let creditsLimit = 200;
  let totalLeads = 0;
  let planName = "Premium Plan";
  let inboxUnread = 0;
  let extraLeadsThisMonth = 0;
  let usagePercent = 0;
  let usageAlert: "none" | "50" | "80" | "100" = "none";

  if (supabase) {
    const { data: sessionData } = await supabase.auth.getSession();
    const session = sessionData.session;

    if (session) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("full_name, client_id")
        .eq("id", session.user.id)
        .maybeSingle();

      const prof = profile as { full_name?: string | null; client_id?: string | null } | null;
      clientName = prof?.full_name ?? clientName;
      const cid = prof?.client_id;
      clientId = cid ?? null;
      if (cid) {
        const { data: clientRow } = await supabase
          .from("clients")
          .select("business_name")
          .eq("id", cid)
          .maybeSingle();
        const bn = (clientRow as { business_name?: string | null } | null)?.business_name;
        if (bn) clientName = bn;
      }
      if (cid) {
        const [credits, unread] = await Promise.all([
          fetchClientCreditUsage(supabase, cid),
          fetchInboxUnreadCount(supabase, cid),
        ]);
        creditsUsed = credits.used;
        creditsLimit = credits.limit;
        totalLeads = credits.totalLeads;
        planName = credits.planName;
        inboxUnread = unread;
        extraLeadsThisMonth = credits.extraThisMonth;
        usagePercent = credits.pctUsed;
        usageAlert = credits.alertLevel;
      }
    }
  }

  return (
    <>
      {clientId ? <DashboardRealtime clientId={clientId} /> : null}
      <DashboardShellClient
        clientName={clientName}
        planName={planName}
        creditsUsed={creditsUsed}
        creditsLimit={creditsLimit}
        totalLeads={totalLeads}
        inboxUnread={inboxUnread}
        extraLeadsThisMonth={extraLeadsThisMonth}
        usagePercent={usagePercent}
        usageAlert={usageAlert}
      >
        {children}
      </DashboardShellClient>
    </>
  );
}

