import type { ReactNode } from "react";
import { getDashboardShell } from "@/lib/auth/getDashboardShell";
import DashboardShellClient from "@/components/layout/DashboardShellClient";
import DashboardRealtime from "@/components/dashboard/realtime/DashboardRealtime";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const { clientId, clientName } = await getDashboardShell();

  return (
    <>
      <DashboardRealtime clientId={clientId} />
      <DashboardShellClient clientId={clientId} clientName={clientName}>
        {children}
      </DashboardShellClient>
    </>
  );
}
