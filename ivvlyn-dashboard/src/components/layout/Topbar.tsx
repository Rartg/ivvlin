"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, ChevronDown, LogOut, Menu, Sparkles, X } from "lucide-react";
import RelativeTime from "@/components/ui/relative-time";
import { cn } from "@/lib/utils";
import type { DashboardNotificationItem } from "@/app/api/dashboard/notifications/route";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type Props = {
  clientName: string;
  onToggleSidebar?: () => void;
};

type PanelAnchor = {
  top: number;
  right: number;
};

const DESKTOP_PANEL_MQ = "(min-width: 1024px)";

export default function Topbar({ clientName, onToggleSidebar }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [items, setItems] = useState<DashboardNotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [isDesktopPanel, setIsDesktopPanel] = useState(false);
  const [panelAnchor, setPanelAnchor] = useState<PanelAnchor | null>(null);
  const hasLoadedRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const planRef = useRef<HTMLDivElement>(null);

  const dateText = new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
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

  useLayoutEffect(() => {
    if (!open || typeof window === "undefined") return;

    const mq = window.matchMedia(DESKTOP_PANEL_MQ);
    const syncMode = () => setIsDesktopPanel(mq.matches);
    syncMode();

    function updateAnchor() {
      if (!mq.matches) {
        setPanelAnchor(null);
        return;
      }
      const bell = bellRef.current;
      if (!bell) return;
      const rect = bell.getBoundingClientRect();
      setPanelAnchor({
        top: rect.bottom + 10,
        right: Math.max(12, window.innerWidth - rect.right),
      });
    }

    updateAnchor();
    const onMqChange = () => {
      syncMode();
      updateAnchor();
    };
    mq.addEventListener("change", onMqChange);
    window.addEventListener("resize", updateAnchor);
    window.addEventListener("scroll", updateAnchor, true);
    return () => {
      mq.removeEventListener("change", onMqChange);
      window.removeEventListener("resize", updateAnchor);
      window.removeEventListener("scroll", updateAnchor, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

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

  const notificationPortal =
    open && mounted
      ? createPortal(
          <>
            <button
              type="button"
              aria-label="Close notifications"
              className="fixed inset-0 z-[200] bg-black/65 backdrop-blur-[2px]"
              onClick={closeNotifications}
            />
            <div
              ref={panelRef}
              className={cn(
                "fixed z-[201] flex flex-col overflow-hidden border border-white/10 bg-[#0a0a0a] shadow-2xl shadow-black/50",
                isDesktopPanel
                  ? "w-[min(400px,calc(100vw-1.5rem))] rounded-xl"
                  : "inset-x-0 bottom-0 max-h-[min(88dvh,640px)] rounded-t-2xl pb-safe shadow-[0_-12px_40px_rgba(0,0,0,0.55)]",
              )}
              style={
                isDesktopPanel && panelAnchor
                  ? { top: panelAnchor.top, right: panelAnchor.right, maxHeight: "min(60vh, 420px)" }
                  : undefined
              }
              role="dialog"
              aria-modal="true"
              aria-label="Notifications"
            >
              {!isDesktopPanel ? (
                <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-white/20" aria-hidden />
              ) : null}
              <NotificationPanelBody
                items={items}
                loading={loading}
                onClose={closeNotifications}
                showClose={!isDesktopPanel}
              />
            </div>
          </>,
          document.body,
        )
      : null;

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-black/90 backdrop-blur-md pt-safe">
        <div className="mx-auto flex min-h-[56px] w-full max-w-[1600px] items-center justify-between gap-2 px-3 py-2 sm:min-h-[64px] sm:gap-4 sm:px-6 sm:py-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleSidebar}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.03] text-[#cfcfcf] lg:hidden"
                aria-label="Open sidebar menu"
              >
                <Menu className="size-[17px]" />
              </button>
              <p className="truncate text-[16px] font-semibold tracking-tight text-white sm:text-[18px] md:text-[20px]">
                Dashboard
              </p>
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-violet-500/25 bg-violet-500/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-violet-200/90">
                <Sparkles className="size-3 opacity-80" />
                Live
              </span>
            </div>
            <p className="mt-0.5 hidden truncate text-[12px] text-[#737373] sm:block md:text-[13px]">
              <span className="text-[#a3a3a3]">{clientName}</span>
              <span className="hidden md:inline"> — {dateText}</span>
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 md:gap-5">
            <div className="hidden md:flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11px] text-[#a3a3a3]">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-40" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              All systems operational
            </div>

            <button
              ref={bellRef}
              type="button"
              onClick={() => {
                setPlanOpen(false);
                const opening = !open;
                setOpen(opening);
                if (opening) void loadNotifications(hasLoadedRef.current);
              }}
              className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-[#a3a3a3] transition-colors hover:border-violet-500/30 hover:bg-violet-500/10 hover:text-white sm:h-10 sm:w-10"
              aria-expanded={open}
              aria-haspopup="dialog"
              aria-label="Notifications"
            >
              <Bell className="size-[17px] sm:size-[18px]" />
              {badgeCount > 0 ? (
                <span className="absolute -right-1 -top-1 flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-violet-500 px-1 text-[9px] font-semibold text-white sm:h-[18px] sm:min-w-[18px] sm:text-[10px]">
                  {actionableCount > 9 ? "9+" : badgeCount}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.03] text-[#d4d4d4] transition-colors hover:border-rose-400/40 hover:bg-rose-500/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-70 sm:h-10 sm:w-auto sm:gap-2 sm:px-3"
              aria-label={loggingOut ? "Logging out" : "Logout"}
            >
              <LogOut className="size-4" />
              <span className="hidden sm:inline text-[11px] font-medium">
                {loggingOut ? "Logging out..." : "Logout"}
              </span>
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
      {notificationPortal}
    </>
  );
}

function NotificationPanelBody({
  items,
  loading,
  onClose,
  showClose = false,
}: {
  items: DashboardNotificationItem[];
  loading: boolean;
  onClose: () => void;
  showClose?: boolean;
}) {
  return (
    <>
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
        <div className="min-w-0">
          <p className="text-[15px] font-medium text-white">Notifications</p>
          <p className="text-[12px] text-[#737373]">Leads and CRM sync for your workspace</p>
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
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {loading && items.length === 0 ? (
          <div className="px-4 py-10 text-center text-[13px] text-[#737373]">Loading…</div>
        ) : items.length === 0 ? (
          <div className="px-4 py-10 text-center text-[13px] text-[#737373]">Nothing new yet.</div>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {items.map((n) => (
              <li key={n.id}>
                <Link
                  href={n.href}
                  className="block px-4 py-3.5 transition-colors hover:bg-white/[0.04] active:bg-white/[0.06]"
                  onClick={onClose}
                >
                  <p className="break-words text-[14px] font-medium leading-snug text-white">{n.title}</p>
                  <p className="mt-1 break-words text-[12px] leading-snug text-[#a3a3a3]">{n.body}</p>
                  <p className="mt-1.5 text-[11px] text-[#525252]">
                    <RelativeTime at={n.created_at} />
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="shrink-0 border-t border-white/[0.06] px-3 py-2 pb-safe">
        <Link
          href="/dashboard/conversations"
          className="block rounded-xl bg-violet-500/15 px-3 py-3 text-center text-[13px] font-medium text-violet-200 hover:bg-violet-500/25 active:bg-violet-500/30"
          onClick={onClose}
        >
          Open inbox
        </Link>
      </div>
    </>
  );
}
