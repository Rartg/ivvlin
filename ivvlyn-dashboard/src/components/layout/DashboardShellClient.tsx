"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import Sidebar from "@/components/layout/Sidebar";
import Topbar from "@/components/layout/Topbar";

type Props = {
  clientName: string;
  planName?: string;
  creditsUsed?: number;
  creditsLimit?: number;
  totalLeads?: number;
  inboxUnread?: number;
  extraLeadsThisMonth?: number;
  usagePercent?: number;
  usageAlert?: "none" | "50" | "80" | "100";
  children: React.ReactNode;
};

export default function DashboardShellClient({
  clientName,
  planName = "Premium Plan",
  creditsUsed = 0,
  creditsLimit = 200,
  totalLeads = 0,
  inboxUnread = 0,
  extraLeadsThisMonth = 0,
  usagePercent = 0,
  usageAlert = "none",
  children,
}: Props) {
  const pathname = usePathname();
  const isFullBleedPage =
    pathname?.startsWith("/dashboard/conversations") || pathname?.startsWith("/dashboard/leads");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  if (isFullBleedPage) {
    return (
      <div className="h-screen overflow-hidden bg-black text-white">
        <Sidebar
          clientName={clientName}
          planName={planName}
          creditsUsed={creditsUsed}
          creditsLimit={creditsLimit}
          totalLeads={totalLeads}
          inboxUnread={inboxUnread}
          extraLeadsThisMonth={extraLeadsThisMonth}
          usagePercent={usagePercent}
          usageAlert={usageAlert}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />
        <div className="flex h-full min-h-0 flex-col overflow-hidden lg:pl-[220px]">
          <Topbar clientName={clientName} onToggleSidebar={() => setMobileNavOpen((v) => !v)} />
          <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <Sidebar
        clientName={clientName}
        planName={planName}
        creditsUsed={creditsUsed}
        creditsLimit={creditsLimit}
        totalLeads={totalLeads}
        inboxUnread={inboxUnread}
        extraLeadsThisMonth={extraLeadsThisMonth}
        usagePercent={usagePercent}
        usageAlert={usageAlert}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />
      <div className="flex min-h-screen min-w-0 flex-col lg:pl-[220px]">
        <Topbar clientName={clientName} onToggleSidebar={() => setMobileNavOpen((v) => !v)} />
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 sm:px-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
