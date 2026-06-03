"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, ChevronDown, LogOut, Menu, Sparkles } from "lucide-react";
import RelativeTime from "@/components/ui/relative-time";
import { cn } from "@/lib/utils";
import type { DashboardNotificationItem } from "@/app/api/dashboard/notifications/route";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type Props = {
  clientName: string;
  onToggleSidebar?: () => void;
};

export default function Topbar({ clientName, onToggleSidebar }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [items, setItems] = useState<DashboardNotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const planRef = useRef<HTMLDivElement>(null);

  const dateText = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(new Date());

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || bellRef.current?.contains(t)) return;
      setOpen(false);
      if (planRef.current?.contains(t)) return;
      setPlanOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  async function loadNotifications() {
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard/notifications", { credentials: "include" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; items?: DashboardNotificationItem[] };
      if (res.ok && d.ok && Array.isArray(d.items)) setItems(d.items);
      else setItems([]);
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const supabase = createSupabaseBrowserClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
    } finally {
      router.replace("/login");
      router.refresh();
      setLoggingOut(false);
    }
  }

  useEffect(() => {
    void loadNotifications();
    const timer = setInterval(() => {
      void loadNotifications();
    }, 20000);
    return () => clearInterval(timer);
  }, []);

  const actionableCount = items.filter((i) => i.kind !== "system").length;
  const badgeCount = actionableCount > 0 ? Math.min(actionableCount, 9) : items.length > 0 ? 1 : 0;

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-black/80 backdrop-blur-md">
      <div className="mx-auto flex min-h-[72px] w-full max-w-[1600px] items-center justify-between gap-3 px-4 py-3 sm:gap-6 sm:px-6">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleSidebar}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.03] text-[#cfcfcf] lg:hidden"
              aria-label="Open sidebar menu"
            >
              <Menu className="size-[17px]" />
            </button>
            <p className="truncate text-[18px] font-semibold tracking-tight text-white md:text-[20px]">Dashboard</p>
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-violet-500/25 bg-violet-500/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-violet-200/90">
              <Sparkles className="size-3 opacity-80" />
              Live
            </span>
          </div>
          <p className="mt-0.5 truncate text-[12px] text-[#737373] md:text-[13px]">
            Good morning, <span className="text-[#a3a3a3]">{clientName}</span> — {dateText}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2 md:gap-5">
          <div className="hidden md:flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11px] text-[#a3a3a3]">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-40" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            All systems operational
          </div>

          <div className="relative">
            <button
              ref={bellRef}
              type="button"
              onClick={() => {
                setPlanOpen(false);
                setOpen((v) => !v);
                if (!open) void loadNotifications();
              }}
              className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-[#a3a3a3] transition-colors hover:border-violet-500/30 hover:bg-violet-500/10 hover:text-white"
              aria-expanded={open}
              aria-haspopup="dialog"
              aria-label="Notifications"
            >
              <Bell className="size-[18px]" />
              {badgeCount > 0 ? (
                <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-violet-500 px-1 text-[10px] font-semibold text-white">
                  {actionableCount > 9 ? "9+" : badgeCount}
                </span>
              ) : null}
            </button>

            {open ? (
              <div
                ref={panelRef}
                className="absolute right-0 top-[calc(100%+10px)] w-[min(100vw-2rem,380px)] overflow-hidden rounded-xl border border-white/[0.1] bg-[#0a0a0a] shadow-2xl shadow-black/50"
                role="dialog"
                aria-label="Notifications"
              >
                <div className="border-b border-white/[0.06] px-4 py-3">
                  <p className="text-[13px] font-medium text-white">Notifications</p>
                  <p className="text-[11px] text-[#737373]">Leads and CRM sync for your workspace</p>
                </div>
                <div className="max-h-[min(60vh,360px)] overflow-y-auto">
                  {loading ? (
                    <div className="px-4 py-8 text-center text-[12px] text-[#737373]">Loading…</div>
                  ) : items.length === 0 ? (
                    <div className="px-4 py-8 text-center text-[12px] text-[#737373]">Nothing new yet.</div>
                  ) : (
                    <ul className="divide-y divide-white/[0.06]">
                      {items.map((n) => (
                        <li key={n.id}>
                          <Link
                            href={n.href}
                            className="block px-4 py-3 transition-colors hover:bg-white/[0.04]"
                            onClick={() => setOpen(false)}
                          >
                            <p className="text-[12px] font-medium text-white">{n.title}</p>
                            <p className="mt-0.5 text-[11px] leading-snug text-[#a3a3a3]">{n.body}</p>
                            <p className="mt-1 text-[10px] text-[#525252]">
                              <RelativeTime at={n.created_at} />
                            </p>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="border-t border-white/[0.06] px-3 py-2">
                  <Link
                    href="/dashboard/conversations"
                    className="block rounded-lg px-2 py-2 text-center text-[11px] font-medium text-violet-300 hover:bg-violet-500/10"
                    onClick={() => setOpen(false)}
                  >
                    Open inbox
                  </Link>
                </div>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={loggingOut}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.03] px-2.5 text-[11px] font-medium text-[#d4d4d4] transition-colors hover:border-rose-400/40 hover:bg-rose-500/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-70 sm:px-3"
          >
            <LogOut className="size-4" />
            <span className="hidden sm:inline">{loggingOut ? "Logging out..." : "Logout"}</span>
          </button>

          <div className="hidden h-8 w-px bg-white/[0.08] md:block" />

          <div ref={planRef} className="relative hidden text-right sm:block">
            <p className="max-w-[200px] truncate text-[12px] font-medium text-white md:max-w-[240px] md:text-[13px]">
              {clientName}
            </p>
            <button
              type="button"
              onClick={() => setPlanOpen((v) => !v)}
              className={cn(
                "mt-1 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] transition-colors",
                planOpen
                  ? "border-violet-400/50 bg-violet-500/15 text-violet-100"
                  : "border-white/[0.15] bg-white/[0.04] text-[#e5e5e5] hover:border-violet-500/35",
              )}
            >
              Premium
              <ChevronDown className={cn("size-3 transition-transform", planOpen && "rotate-180")} />
            </button>
            {planOpen ? (
              <div className="absolute right-0 z-40 mt-2 w-56 rounded-xl border border-white/[0.1] bg-[#0a0a0a] p-3 text-left shadow-xl">
                <p className="text-[11px] text-[#a3a3a3]">You&apos;re on the Premium client workspace.</p>
                <a
                  href="mailto:founder@ivvlin.com?subject=Ivvlins%20portal%20—%20Premium"
                  className="mt-2 block rounded-lg bg-violet-600/20 py-2 text-center text-[11px] font-medium text-violet-200 hover:bg-violet-600/30"
                >
                  Contact IVVLIN
                </a>
                <button
                  type="button"
                  className="mt-2 w-full rounded-lg py-2 text-[11px] text-[#737373] hover:bg-white/[0.04] hover:text-white"
                  onClick={() => {
                    setPlanOpen(false);
                    router.push("/dashboard/analytics");
                  }}
                >
                  View analytics
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
