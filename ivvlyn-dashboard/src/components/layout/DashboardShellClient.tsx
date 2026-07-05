"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Sidebar from "@/components/layout/Sidebar";
import Topbar from "@/components/layout/Topbar";
import { DashboardThemeProvider, useDashboardTheme } from "@/contexts/DashboardThemeContext";
import { dashShellBg, dashShellBgFull } from "@/lib/dashboard/theme-classes";
import { cn } from "@/lib/utils";

type Props = {
  clientId: string | null;
  clientName: string;
  planName?: string;
  creditsUsed?: number;
  creditsLimit?: number;
  totalLeads?: number;
  inboxUnread?: number;
  extraLeadsThisMonth?: number;
  usagePercent?: number;
  usageAlert?: "none" | "50" | "80" | "100";
  shellApiPath?: string;
  shellStatsReady?: boolean;
  adminImpersonateClientId?: string | null;
  impersonationBanner?: React.ReactNode;
  children: React.ReactNode;
};

function DashboardShellInner({
  clientId,
  clientName: initialClientName,
  planName: initialPlanName = "Premium Plan",
  creditsUsed: initialCreditsUsed = 0,
  creditsLimit: initialCreditsLimit = 200,
  totalLeads: initialTotalLeads = 0,
  inboxUnread: initialInboxUnread = 0,
  extraLeadsThisMonth: initialExtra = 0,
  usagePercent: initialPct = 0,
  usageAlert: initialAlert = "none",
  shellApiPath = "/api/dashboard/shell",
  shellStatsReady = false,
  adminImpersonateClientId,
  impersonationBanner,
  children,
}: Props) {
  const { isLight } = useDashboardTheme();
  const pathname = usePathname();
  const isFullBleedPage =
    pathname?.startsWith("/dashboard/conversations") || pathname?.startsWith("/dashboard/leads");

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [clientName, setClientName] = useState(initialClientName);
  const [planName, setPlanName] = useState(initialPlanName);
  const [creditsUsed, setCreditsUsed] = useState(initialCreditsUsed);
  const [creditsLimit, setCreditsLimit] = useState(initialCreditsLimit);
  const [totalLeads, setTotalLeads] = useState(initialTotalLeads);
  const [inboxUnread, setInboxUnread] = useState(initialInboxUnread);
  const [extraLeadsThisMonth, setExtraLeadsThisMonth] = useState(initialExtra);
  const [usagePercent, setUsagePercent] = useState(initialPct);
  const [usageAlert, setUsageAlert] = useState(initialAlert);

  useEffect(() => {
    if (!clientId || shellStatsReady) return;
    let cancelled = false;
    fetch(shellApiPath, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.ok) return;
        if (data.clientName) setClientName(data.clientName);
        if (data.planName) setPlanName(data.planName);
        if (typeof data.creditsUsed === "number") setCreditsUsed(data.creditsUsed);
        if (typeof data.creditsLimit === "number") setCreditsLimit(data.creditsLimit);
        if (typeof data.totalLeads === "number") setTotalLeads(data.totalLeads);
        if (typeof data.inboxUnread === "number") setInboxUnread(data.inboxUnread);
        if (typeof data.extraLeadsThisMonth === "number") setExtraLeadsThisMonth(data.extraLeadsThisMonth);
        if (typeof data.usagePercent === "number") setUsagePercent(data.usagePercent);
        if (data.usageAlert) setUsageAlert(data.usageAlert);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [clientId, shellApiPath, shellStatsReady]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => {
      if (mq.matches) setMobileNavOpen(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const shell = (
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
      adminImpersonateClientId={adminImpersonateClientId}
    />
  );

  if (isFullBleedPage) {
    return (
      <div data-dashboard-theme={isLight ? "light" : "dark"} className={cn(dashShellBgFull(isLight))}>
        {shell}
        <div className="flex h-full min-h-0 flex-col overflow-hidden lg:ml-[220px]">
          <Topbar clientName={clientName} onToggleSidebar={() => setMobileNavOpen((v) => !v)} />
          <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
        </div>
      </div>
    );
  }

  return (
    <div data-dashboard-theme={isLight ? "light" : "dark"} className={cn(dashShellBg(isLight))}>
      {shell}
      <div className="flex min-h-screen min-w-0 flex-col lg:ml-[220px]">
        {impersonationBanner}
        <Topbar clientName={clientName} onToggleSidebar={() => setMobileNavOpen((v) => !v)} />
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 sm:px-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}

export default function DashboardShellClient(props: Props) {
  return (
    <DashboardThemeProvider>
      <DashboardShellInner {...props} />
    </DashboardThemeProvider>
  );
}
