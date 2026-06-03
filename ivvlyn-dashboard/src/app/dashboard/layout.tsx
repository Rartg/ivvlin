import type { ReactNode } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireClient } from "@/lib/auth/requireClient";
import DashboardShellClient from "@/components/layout/DashboardShellClient";
import DashboardRealtime from "@/components/dashboard/realtime/DashboardRealtime";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  await requireClient();
  const supabase = await createSupabaseServerClient();
  let clientName = "Client";
  let clientId: string | null = null;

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
      clientId = prof?.client_id ?? null;
      if (clientId) {
        const { data: clientRow } = await supabase
          .from("clients")
          .select("business_name")
          .eq("id", clientId)
          .maybeSingle();
        const bn = (clientRow as { business_name?: string | null } | null)?.business_name;
        if (bn) clientName = bn;
      }
    }
  }

  return (
    <>
      {clientId ? <DashboardRealtime clientId={clientId} /> : null}
      <DashboardShellClient clientId={clientId} clientName={clientName}>
        {children}
      </DashboardShellClient>
    </>
  );
}
