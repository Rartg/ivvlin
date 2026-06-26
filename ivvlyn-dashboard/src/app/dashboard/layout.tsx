import type { ReactNode } from "react";
import { getDashboardShell } from "@/lib/auth/getDashboardShell";
import DashboardShellClient from "@/components/layout/DashboardShellClient";
import DashboardRealtime from "@/components/dashboard/realtime/DashboardRealtime";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const shell = await getDashboardShell();

  return (
    <>
      <DashboardRealtime clientId={shell.clientId} />
      <DashboardShellClient
        clientId={shell.clientId}
        clientName={shell.clientName}
        planName={shell.planName}
        creditsUsed={shell.creditsUsed}
        creditsLimit={shell.creditsLimit}
        totalLeads={shell.totalLeads}
        inboxUnread={shell.inboxUnread}
        extraLeadsThisMonth={shell.extraLeadsThisMonth}
        usagePercent={shell.usagePercent}
        usageAlert={shell.usageAlert}
        shellStatsReady
      >
        {children}
      </DashboardShellClient>
    </>
  );
}
