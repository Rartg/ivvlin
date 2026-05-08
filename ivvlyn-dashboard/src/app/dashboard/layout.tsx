import type { ReactNode } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireClient } from "@/lib/auth/requireClient";
import DashboardShellClient from "@/components/layout/DashboardShellClient";
import DashboardRealtime from "@/components/dashboard/realtime/DashboardRealtime";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  await requireClient();
  const supabase = await createSupabaseServerClient();
  let clientName = "Demo Client";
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
    }
  }

  return (
    <>
      {clientId ? <DashboardRealtime clientId={clientId} /> : null}
      <DashboardShellClient clientName={clientName}>{children}</DashboardShellClient>
    </>
  );
}

