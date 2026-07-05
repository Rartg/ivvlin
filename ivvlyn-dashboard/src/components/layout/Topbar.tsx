"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, ChevronDown, LogOut, Menu, Sparkles, X } from "lucide-react";
import RelativeTime from "@/components/ui/relative-time";
import ThemeToggle from "@/components/layout/ThemeToggle";
import { useDashboardTheme } from "@/contexts/DashboardThemeContext";
import { dashLightTopbar } from "@/lib/dashboard/theme-classes";
import type { DashboardNotificationItem } from "@/app/api/dashboard/notifications/route";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

type Props = {
  clientName: string;
  onToggleSidebar?: () => void;
};

const MOBILE_MQ = "(max-width: 1023px)";

function useIsMobileViewport() {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia(MOBILE_MQ);
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  return isMobile;
}

export default function Topbar({ clientName, onToggleSidebar }: Props) {
  const router = useRouter();
  const { isLight } = useDashboardTheme();
  const [open, setOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [items, setItems] = useState<DashboardNotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [mounted, setMounted] = useState(false);
  const isMobile = useIsMobileViewport();
  const hasLoadedRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const planRef = useRef<HTMLDivElement>(null);

  const dateText = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(new Date());

  useEffect(() => {
    setMounted(true);
  }, []);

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

  useEffect(() => {
    if (!open || !isMobile) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open, isMobile]);

  async function loadNotifications(silent = false) {
    if (!silent && !hasLoadedRef.current) setLoading(true);
    try {
      const res = await fetch("/api/dashboard/notifications", { credentials: "include" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; items?: DashboardNotificationItem[] };
      if (res.ok && d.ok && Array.isArray(d.items)) {
        setItems(d.items);
        hasLoadedRef.current = true;
      } else if (!hasLoadedRef.current) {
        setItems([]);
      }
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
    void loadNotifications(true);
    const timer = setInterval(() => {
      void loadNotifications(true);
    }, 20000);
    return () => clearInterval(timer);
  }, []);

  const actionableCount = items.filter((i) => i.kind !== "system").length;
  const badgeCount = actionableCount > 0 ? Math.min(actionableCount, 9) : items.length > 0 ? 1 : 0;

  function closeNotifications() {
    setOpen(false);
  }

  const mobileNotificationPortal =
    open && mounted && isMobile
      ? createPortal(
          <>
            <button
              type="button"
              aria-label="Close notifications"
              className="fixed inset-0 z-[200] bg-black/65 backdrop-blur-[2px] lg:hidden"
              onClick={closeNotifications}
            />
            <div
              ref={panelRef}
              className="fixed inset-x-0 bottom-0 z-[201] flex max-h-[min(88dvh,640px)] flex-col overflow-hidden rounded-t-2xl border border-white/10 bg-[#0a0a0a] pb-safe shadow-[0_-12px_40px_rgba(0,0,0,0.55)] lg:hidden"
              role="dialog"
              aria-modal="true"
              aria-label="Notifications"
            >
              <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-white/20" aria-hidden />
              <NotificationPanelBody items={items} loading={loading} onClose={closeNotifications} showClose mobile />
            </div>
          </>,
          document.body,
        )
      : null;

  return (
    <>
      <header
        className={cn(
          "sticky top-0 z-30 border-b pt-safe backdrop-blur-md lg:pt-0",
          isLight ? cn("border-[rgba(80,55,35,0.14)]", dashLightTopbar(true)) : "border-white/[0.06] bg-black/80",
        )}
      >
        <div className="mx-auto flex min-h-[56px] w-full max-w-[1600px] items-center justify-between gap-2 px-3 py-2 sm:gap-6 sm:px-6 lg:min-h-[72px] lg:py-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleSidebar}
                className={cn(
                  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border lg:hidden",
                  isLight
                    ? "border-black/10 bg-white/70 text-[#374151]"
                    : "border-white/[0.1] bg-white/[0.03] text-[#cfcfcf]",
                )}
                aria-label="Open sidebar menu"
              >
                <Menu className="size-[17px]" />
              </button>
              <p
                className={cn(
                  "truncate text-[16px] font-semibold tracking-tight sm:text-[18px] lg:text-[20px]",
                  isLight ? "text-[#0A0A0A]" : "text-white",
                )}
              >
                Dashboard
              </p>
              <span className="dash-keep-white hidden sm:inline-flex items-center gap-1 rounded-full border border-violet-500/25 bg-violet-500/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-violet-200/90">
                <Sparkles className="size-3 opacity-80" />
                Live
              </span>
            </div>
            <p className={cn("mt-0.5 hidden truncate text-[12px] sm:block lg:text-[13px]", isLight ? "text-[#8a745e]" : "text-[#737373]")}>
              Good morning, <span className={isLight ? "text-[#5f4b38]" : "text-[#a3a3a3]"}>{clientName}</span>
              <span className="hidden md:inline"> — {dateText}</span>
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 md:gap-5">
            <div
              className={cn(
                "hidden md:flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px]",
                isLight ? "border-[rgba(120,83,45,0.14)] bg-[rgba(255,250,241,0.65)] text-[#5f4b38]" : "border-white/[0.08] bg-white/[0.03] text-[#a3a3a3]",
              )}
            >
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-40" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              All systems operational
            </div>

            <ThemeToggle />

            <div className="relative">
              <button
                ref={bellRef}
                type="button"
                onClick={() => {
                  setPlanOpen(false);
                  const opening = !open;
                  setOpen(opening);
                  if (opening) void loadNotifications(hasLoadedRef.current);
                }}
                className={cn(
                  "relative flex h-9 w-9 items-center justify-center rounded-xl border transition-colors lg:h-10 lg:w-10",
                  isLight
                    ? "border-[rgba(120,83,45,0.14)] bg-[rgba(255,250,241,0.72)] text-[#5f4b38] hover:border-[rgba(184,135,70,0.35)] hover:bg-[rgba(255,255,255,0.85)] hover:text-[#1f1710]"
                    : "border-white/[0.08] bg-white/[0.04] text-[#a3a3a3] hover:border-violet-500/30 hover:bg-violet-500/10 hover:text-white",
                )}
                aria-expanded={open}
                aria-haspopup="dialog"
                aria-label="Notifications"
              >
                <Bell className="size-[17px] lg:size-[18px]" />
                {badgeCount > 0 ? (
                  <span className="dash-keep-white absolute -right-1 -top-1 flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-violet-500 px-1 text-[9px] font-semibold text-white lg:h-[18px] lg:min-w-[18px] lg:text-[10px]">
                    {actionableCount > 9 ? "9+" : badgeCount}
                  </span>
                ) : null}
              </button>

              {open && mounted && !isMobile ? (
                <div
                  ref={panelRef}
                  className="absolute right-0 top-[calc(100%+10px)] z-50 hidden w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-white/[0.1] bg-[#0a0a0a] shadow-2xl shadow-black/50 lg:flex"
                  role="dialog"
                  aria-label="Notifications"
                >
                  <NotificationPanelBody items={items} loading={loading} onClose={closeNotifications} />
                </div>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-xl border px-2.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-70 lg:h-10 lg:px-3",
                isLight
                  ? "border-[rgba(120,83,45,0.14)] bg-[rgba(255,250,241,0.72)] text-[#3d2f22] hover:border-[rgba(184,135,70,0.3)] hover:bg-[rgba(255,255,255,0.85)]"
                  : "border-white/[0.1] bg-white/[0.03] text-[#d4d4d4] hover:border-rose-400/40 hover:bg-rose-500/10 hover:text-white",
              )}
              aria-label={loggingOut ? "Logging out" : "Logout"}
            >
              <LogOut className="size-4" />
              <span className="hidden sm:inline">{loggingOut ? "Logging out..." : "Logout"}</span>
            </button>

            <div className={cn("hidden h-8 w-px md:block", isLight ? "bg-black/[0.08]" : "bg-white/[0.08]")} />

            <div ref={planRef} className="relative hidden text-right sm:block">
              <p
                className={cn(
                  "max-w-[200px] truncate text-[12px] font-medium md:max-w-[240px] md:text-[13px]",
                  isLight ? "text-[#0A0A0A]" : "text-white",
                )}
              >
                {clientName}
              </p>
              <button
                type="button"
                onClick={() => setPlanOpen((v) => !v)}
                className={cn(
                  "mt-1 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] transition-colors",
                  planOpen
                    ? "border-violet-400/50 bg-violet-500/15 text-violet-100"
                    : isLight
                      ? "border-black/10 bg-white/70 text-[#374151] hover:border-violet-500/35"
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
      {mobileNotificationPortal}
    </>
  );
}

function NotificationPanelBody({
  items,
  loading,
  onClose,
  showClose = false,
  mobile = false,
}: {
  items: DashboardNotificationItem[];
  loading: boolean;
  onClose: () => void;
  showClose?: boolean;
  mobile?: boolean;
}) {
  return (
    <>
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
        <div className="min-w-0">
          <p className={cn("font-medium text-white", mobile ? "text-[15px]" : "text-[13px]")}>Notifications</p>
          <p className={cn("text-[#737373]", mobile ? "text-[12px]" : "text-[11px]")}>
            Leads and CRM sync for your workspace
          </p>
        </div>
        {showClose ? (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-[#a3a3a3]"
            aria-label="Close notifications"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      <div className="max-h-[min(60vh,360px)] overflow-y-auto overscroll-contain">
        {loading && items.length === 0 ? (
          <div className="px-4 py-8 text-center text-[12px] text-[#737373]">Loading…</div>
        ) : items.length === 0 ? (
          <div className="px-4 py-8 text-center text-[12px] text-[#737373]">Nothing new yet.</div>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {items.map((n) => (
              <li key={n.id}>
                <Link
                  href={n.href}
                  className="block px-4 py-3 transition-colors hover:bg-white/[0.04] active:bg-white/[0.06]"
                  onClick={onClose}
                >
                  <p className="break-words text-[12px] font-medium leading-snug text-white lg:text-[12px]">{n.title}</p>
                  <p className="mt-0.5 break-words text-[11px] leading-snug text-[#a3a3a3]">{n.body}</p>
                  <p className="mt-1 text-[10px] text-[#525252]">
                    <RelativeTime at={n.created_at} />
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={cn("shrink-0 border-t border-white/[0.06] px-3 py-2", mobile && "pb-safe")}>
        <Link
          href="/dashboard/conversations"
          className={cn(
            "block rounded-lg px-2 py-2 text-center text-[11px] font-medium text-violet-300 hover:bg-violet-500/10",
            mobile && "rounded-xl bg-violet-500/15 py-3 text-[13px] text-violet-200 hover:bg-violet-500/25",
          )}
          onClick={onClose}
        >
          Open inbox
        </Link>
      </div>
    </>
  );
}
