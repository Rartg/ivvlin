import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { createAdminDataClient, fetchAdminClientById } from "@/lib/admin/clients-query";
import DashboardShellClient from "@/components/layout/DashboardShellClient";
import DashboardRealtime from "@/components/dashboard/realtime/DashboardRealtime";

export default async function AdminTenantLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ clientId: string }>;
}) {
  await requireAdmin();
  const { clientId } = await params;
  const supabase = await createAdminDataClient();
  if (!supabase) notFound();

  const client = await fetchAdminClientById(supabase, clientId);
  if (!client) notFound();

  const businessName = client.business_name || client.name;

  return (
    <>
      <DashboardRealtime clientId={clientId} />
      <DashboardShellClient
        clientId={clientId}
        clientName={businessName}
        shellApiPath={`/api/admin/tenant-shell?clientId=${encodeURIComponent(clientId)}`}
        adminImpersonateClientId={clientId}
        impersonationBanner={
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1A1A1A] bg-[#0A0A0A] px-4 py-2 text-[12px] text-[#aaa] lg:pl-[220px]">
            <span>
              Admin view · <span className="text-white">{businessName}</span>
            </span>
            <Link
              href="/admin"
              className="rounded-md border border-[#333] px-2.5 py-1 text-[11px] text-white hover:bg-white/5"
            >
              ← All clients
            </Link>
          </div>
        }
      >
        {children}
      </DashboardShellClient>
    </>
  );
}
