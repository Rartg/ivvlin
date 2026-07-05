"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
  CalendarCheck2,
  House,
  Inbox,
  Settings,
  Users,
  Webhook,
  Workflow,
} from "lucide-react";
import CreditUsageBar from "@/components/layout/CreditUsageBar";
import { useDashboardTheme } from "@/contexts/DashboardThemeContext";
import { dashLightSidebar } from "@/lib/dashboard/theme-classes";
import {
  adminConversationsHref,
  adminLeadsHref,
  adminTenantQuery,
  adminVisitsHref,
} from "@/lib/dashboard/admin-tenant-links";
import { cn } from "@/lib/utils";

type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: number;
  adminOnly?: boolean;
};

const navItems: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: House },
  { label: "Leads", href: "/dashboard/leads", icon: Users },
  { label: "Inbox", href: "/dashboard/conversations", icon: Inbox },
  { label: "Messaging ops", href: "/dashboard/messaging", icon: Activity, adminOnly: true },
  { label: "Automation", href: "/dashboard/automation", icon: Webhook },
  { label: "Site Visits", href: "/dashboard/visits", icon: CalendarCheck2 },
  { label: "Analytics", href: "/dashboard/analytics", icon: BarChart3 },
  { label: "CRM Sync", href: "/dashboard/crm-sync", icon: Workflow },
  { label: "Settings", href: "/dashboard/settings", icon: Settings, adminOnly: true },
];

type Props = {
  clientName: string;
  planName: string;
  creditsUsed: number;
  creditsLimit: number;
  totalLeads?: number;
  inboxUnread?: number;
  extraLeadsThisMonth?: number;
  usagePercent?: number;
  usageAlert?: "none" | "50" | "80" | "100";
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  adminImpersonateClientId?: string | null;
};

type SidebarContentProps = {
  clientName: string;
  planName: string;
  creditsUsed: number;
  creditsLimit: number;
  inboxUnread: number;
  extraLeadsThisMonth: number;
  usagePercent: number;
  usageAlert: "none" | "50" | "80" | "100";
  impersonateId: string | null;
  visibleNav: Array<{ label: string; href: string; icon: LucideIcon; badge?: number }>;
  onCloseMobile?: () => void;
};

function SidebarContent({
  clientName,
  planName,
  creditsUsed,
  creditsLimit,
  inboxUnread,
  extraLeadsThisMonth,
  usagePercent,
  usageAlert,
  impersonateId,
  visibleNav,
  onCloseMobile,
}: SidebarContentProps) {
  const pathname = usePathname() ?? "";
  const { isLight } = useDashboardTheme();

  const initials = clientName
    .split(" ")
    .map((chunk) => chunk[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="flex h-full flex-col">
      <div>
        <p className={cn("text-[14px] font-semibold tracking-[0.15em]", isLight ? "text-[#1f1710]" : "text-white")}>
          IVVLIN
        </p>
        <p className={cn("mt-1 text-[10px] uppercase tracking-[0.12em]", isLight ? "text-[#8a745e]" : "text-[#555]")}>
          {impersonateId ? "Admin · Tenant view" : "Client Portal"}
        </p>
      </div>

      <nav className="mt-8 space-y-0.5">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const active =
            pathname === item.href ||
            (item.href !== "/dashboard" &&
              !item.href.startsWith("/admin?") &&
              pathname.startsWith(item.href.split("?")[0] ?? item.href));
          const heavyRoute =
            item.href === "/dashboard/leads" || item.href === "/dashboard/conversations";
          return (
            <Link
              key={item.label}
              href={item.href}
              prefetch={heavyRoute ? false : undefined}
              onClick={onCloseMobile}
              className={cn(
                "group relative flex items-center justify-between rounded-lg px-3 py-2.5 text-[13px] transition-colors duration-150",
                isLight
                  ? "text-[#8a745e] hover:bg-[rgba(255,255,255,0.55)] hover:text-[#1f1710]"
                  : "text-[#737373] hover:bg-white/[0.04] hover:text-white",
              )}
            >
              {active ? (
                <motion.span
                  className="absolute left-0 top-1/2 h-6 -translate-y-1/2 rounded-full bg-violet-500"
                  initial={{ width: 0 }}
                  animate={{ width: 3 }}
                  transition={{ duration: 0.2, ease: "easeOut" }}
                />
              ) : null}
              <span className={cn("flex items-center gap-2.5", active && (isLight ? "text-[#1f1710]" : "text-white"))}>
                <Icon
                  size={17}
                  className={cn(
                    active ? (isLight ? "text-[#b88746]" : "text-violet-400") : isLight ? "text-[#b8a48f] group-hover:text-[#1f1710]" : "text-[#555] transition-colors group-hover:text-white",
                  )}
                />
                {item.label}
              </span>
              {item.badge ? (
                <span className="rounded-md bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-medium text-violet-200">
                  {item.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto space-y-4">
        <CreditUsageBar
          used={creditsUsed}
          limit={creditsLimit}
          extraThisMonth={extraLeadsThisMonth}
          usagePercent={usagePercent}
          usageAlert={usageAlert}
        />

        <div
          className={cn(
            "rounded-xl border p-4",
            isLight
              ? "dash-glass-card border-[rgba(120,83,45,0.14)] bg-[rgba(255,250,241,0.72)]"
              : "border-[#1A1A1A] bg-[#0D0D0D]",
          )}
        >
          <p className={cn("text-[10px] uppercase tracking-[0.12em]", isLight ? "text-[#9ca3af]" : "text-[#444]")}>
            VAANI
          </p>
          <div className="mt-2 flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5 items-center justify-center">
              <span className="h-2 w-2 rounded-full bg-[#6C5CE7]" />
              <motion.span
                className="absolute h-2 w-2 rounded-full border border-[#6C5CE7]"
                animate={{ scale: [1, 1.4, 1], opacity: [1, 0, 1] }}
                transition={{ duration: 2.5, repeat: Infinity, ease: "easeOut" }}
              />
            </span>
            <span className={cn("text-[13px]", isLight ? "text-[#0A0A0A]" : "text-white")}>Live</span>
            <span className={cn("text-[11px]", isLight ? "text-[#9ca3af]" : "text-[#555]")}>Active</span>
          </div>

          <div className={cn("my-4 h-px", isLight ? "bg-black/[0.06]" : "bg-[#1A1A1A]")} />

          <div className="flex items-center gap-3">
            <div
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-full text-[12px]",
                isLight ? "bg-black/[0.06] text-[#0A0A0A]" : "bg-[#1A1A1A] text-white",
              )}
            >
              {initials}
            </div>
            <div className="min-w-0">
              <p className={cn("truncate text-[13px]", isLight ? "text-[#0A0A0A]" : "text-white")}>{clientName}</p>
              <p className={cn("truncate text-[11px]", isLight ? "text-[#6b7280]" : "text-[#555]")}>{planName}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Sidebar({
  clientName,
  planName,
  creditsUsed,
  creditsLimit,
  totalLeads = 0,
  inboxUnread = 0,
  extraLeadsThisMonth = 0,
  usagePercent = 0,
  usageAlert = "none",
  mobileOpen = false,
  onCloseMobile,
  adminImpersonateClientId,
}: Props) {
  const impersonateId = adminImpersonateClientId?.trim() || null;
  const { isLight } = useDashboardTheme();

  const visibleNav = (impersonateId
    ? [
        { label: "Dashboard", href: `/admin/tenant/${encodeURIComponent(impersonateId)}`, icon: House },
        { label: "Leads", href: adminLeadsHref(impersonateId), icon: Users },
        {
          label: "Inbox",
          href: adminConversationsHref(impersonateId),
          icon: Inbox,
          badge: inboxUnread > 0 ? inboxUnread : undefined,
        },
        { label: "Site Visits", href: adminVisitsHref(impersonateId), icon: CalendarCheck2 },
        { label: "Credits", href: `/admin/credits${adminTenantQuery(impersonateId)}`, icon: BarChart3 },
      ]
    : navItems.filter((item) => !item.adminOnly)
  ).map((item) =>
    item.href.includes("/conversations") && inboxUnread > 0 && !item.badge
      ? { ...item, badge: inboxUnread }
      : item,
  );

  const contentProps: SidebarContentProps = {
    clientName,
    planName,
    creditsUsed,
    creditsLimit,
    inboxUnread,
    extraLeadsThisMonth,
    usagePercent,
    usageAlert,
    impersonateId,
    visibleNav,
    onCloseMobile,
  };

  return (
    <>
      {/* Desktop: fixed column — always visible, never slides over content */}
      <aside
        className={cn(
          "fixed left-0 top-0 z-30 hidden h-screen w-[220px] px-4 pb-5 pt-6 lg:block",
          isLight
            ? cn("border-r", dashLightSidebar(true))
            : "border-r border-[#1A1A1A] bg-black",
        )}
      >
        <SidebarContent {...contentProps} />
      </aside>

      {/* Mobile: drawer overlay only below lg */}
      {mobileOpen ? (
        <button
          type="button"
          aria-label="Close menu"
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[1px] lg:hidden"
          onClick={onCloseMobile}
        />
      ) : null}
      <aside
        className={cn(
          "fixed left-0 top-0 z-50 flex h-[100dvh] w-[min(280px,88vw)] flex-col px-4 pb-safe pt-safe transition-transform duration-200 lg:hidden",
          isLight
            ? cn("border-r", dashLightSidebar(true))
            : "border-r border-[#1A1A1A] bg-black",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <SidebarContent {...contentProps} />
      </aside>
    </>
  );
}
