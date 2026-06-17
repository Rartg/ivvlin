"use client";

import type { LucideIcon } from "lucide-react";
import type { Client, UserRole } from "@/lib/types";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  BarChart3,
  Building2,
  ChevronLeft,
  CreditCard,
  Inbox,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Settings,
  Users,
  Webhook,
  CalendarCheck2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import ClientSwitcher from "./ClientSwitcher";
import { useAdminContext } from "./AdminContext";

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
};

type Props = {
  clients: Client[];
  userName: string;
  userRole: UserRole;
};

export default function AdminSidebar({ clients, userName, userRole }: Props) {
  const pathname = usePathname() ?? "";
  const { activeClientId, setActiveClientId } = useAdminContext();

  async function onSignOut() {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    window.location.assign("/login");
  }

  const qs = activeClientId ? `?clientId=${encodeURIComponent(activeClientId)}` : "";

  const navItems: NavItem[] = [
    {
      href: activeClientId ? `/admin/tenant/${encodeURIComponent(activeClientId)}` : `/admin`,
      label: "Overview",
      icon: LayoutDashboard,
      active: pathname === "/admin" || pathname.startsWith("/admin/tenant/"),
    },
    { href: `/admin/credits${qs}`, label: "Costs & Credits", icon: CreditCard, active: pathname.startsWith("/admin/credits") },
    { href: `/admin/clients${qs}`, label: "Clients", icon: Building2, active: pathname.startsWith("/admin/clients") },
    { href: `/admin/leads${qs}`, label: "All Leads", icon: Users, active: pathname.startsWith("/admin/leads") },
    { href: `/admin/conversations${qs}`, label: "Conversations", icon: Inbox, active: pathname.startsWith("/admin/conversations") },
    { href: `/admin/visits${qs}`, label: "Visits", icon: CalendarCheck2, active: pathname.startsWith("/admin/visits") },
    { href: `/admin/webhooks${qs}`, label: "Webhooks", icon: Webhook, active: pathname.startsWith("/admin/webhooks") },
    { href: `/admin/analytics${qs}`, label: "Analytics", icon: BarChart3, active: pathname.startsWith("/admin/analytics") },
    { href: `/admin/settings${qs}`, label: "Settings", icon: Settings, active: pathname.startsWith("/admin/settings") },
  ];

  return (
    <aside className="fixed bottom-0 left-0 top-0 z-50 w-[220px] border-r border-[#1A1A1A] bg-black px-4 pb-5 pt-6">
      <div className="flex h-full flex-col">
        <div>
          <p className="text-[14px] font-semibold tracking-[0.15em] text-white">IVVLIN</p>
          <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-[#555]">Admin Console</p>
        </div>

        <div className="mt-6">
          <ClientSwitcher clients={clients} />
        </div>

        <nav className="mt-6 space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                href={item.href}
                prefetch
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13px] transition-colors duration-150",
                  item.active
                    ? "bg-white/[0.06] text-white"
                    : "text-[#737373] hover:bg-white/[0.04] hover:text-white",
                )}
              >
                <Icon className="h-4 w-4 shrink-0 opacity-80" />
                {item.label}
              </Link>
            );
          })}
          <Link
            href="/"
            className="mt-1 inline-flex items-center gap-2 rounded-lg px-3 py-2.5 text-[13px] text-[#737373] transition-colors hover:bg-white/[0.04] hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Website
          </Link>
          {activeClientId ? (
            <button
              type="button"
              className="mt-1 flex w-full items-center rounded-lg px-3 py-2.5 text-left text-[13px] text-[#737373] transition-colors hover:bg-white/[0.04] hover:text-white"
              onClick={() => setActiveClientId(null)}
            >
              <ChevronLeft className="mr-2 h-4 w-4" />
              Back to All Clients
            </button>
          ) : null}
        </nav>

        <div className="mt-auto space-y-4 border-t border-[#1A1A1A] pt-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1A1A1A] text-[12px] text-white">
              {userName.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] text-white">{userName}</p>
              <p className="text-[11px] uppercase tracking-wide text-[#555]">{userRole}</p>
            </div>
            <Link
              href="/admin/settings"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#737373] transition-colors hover:bg-white/[0.04] hover:text-white"
              aria-label="Settings"
            >
              <Settings className="h-4 w-4" />
            </Link>
          </div>

          <button
            type="button"
            className="flex w-full items-center rounded-lg px-3 py-2 text-[13px] text-[#737373] transition-colors hover:bg-white/[0.04] hover:text-white"
            onClick={onSignOut}
          >
            <LogOut className="mr-2 h-4 w-4" />
            Sign out
          </button>
        </div>
      </div>
    </aside>
  );
}
