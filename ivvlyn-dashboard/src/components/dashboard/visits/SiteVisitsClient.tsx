"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDistanceToNow, isPast } from "date-fns";
import {
  ExternalLink,
  MapPin,
  MessageCircle,
  CheckCircle2,
  UserX,
  CalendarPlus,
  Loader2,
  History,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { buildConversationsPath } from "@/lib/conversations/inbox-filter";
import type { RescheduleHistoryEntry } from "@/lib/site-visits/reschedule-history";
import VisitReschedulePicker from "@/components/dashboard/visits/VisitReschedulePicker";
import VisitRescheduleHistorySheet from "@/components/dashboard/visits/VisitRescheduleHistorySheet";
import { formatSiteVisitIst } from "@/lib/site-visits/ist-time";

export type SiteVisitRow = {
  id: string;
  lead_id: string;
  lead_name: string | null;
  lead_phone: string | null;
  project_name: string | null;
  scheduled_at: string;
  status: string | null;
  maps_link: string | null;
  created_at: string;
  completed_at: string | null;
  lead_rating: number | null;
  reschedule_count: number | null;
  reschedule_history?: RescheduleHistoryEntry[];
  no_show_message_sent?: boolean | null;
};

type Props = {
  visits: SiteVisitRow[];
};

type ViewTab = "all" | "upcoming" | "past";
type PendingAction = "complete" | "no_show" | "reschedule" | "demo_no_show" | null;

/** Shared column template — header and rows must match exactly. */
const TABLE_GRID =
  "md:grid md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_7rem_minmax(0,1fr)] md:gap-x-5 md:items-center";

const BTN_BASE =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors disabled:opacity-50";

function statusLabel(status: string | null): string {
  const s = String(status ?? "confirmed").toLowerCase();
  if (s === "no_show" || s === "site_visit_no_show") return "No show";
  if (s === "confirmed") return "Confirmed";
  if (s === "completed") return "Completed";
  if (s === "rescheduled") return "Rescheduled";
  if (s === "scheduled") return "Scheduled";
  return String(status ?? "confirmed").replace(/_/g, " ");
}

function statusClass(status: string | null, past: boolean): string {
  const s = String(status ?? "confirmed").toLowerCase();
  if (s === "completed") return "border-emerald-500/35 bg-emerald-500/12 text-emerald-100";
  if (s === "no_show") return "border-red-500/35 bg-red-500/12 text-red-100";
  if (s === "rescheduled") return "border-sky-500/35 bg-sky-500/12 text-sky-100";
  if (s === "confirmed") return "border-emerald-500/35 bg-emerald-500/12 text-emerald-100";
  if (past) return "border-amber-500/35 bg-amber-500/12 text-amber-100";
  return "border-violet-500/35 bg-violet-500/12 text-violet-100";
}

export default function SiteVisitsClient({ visits: initialVisits }: Props) {
  const router = useRouter();
  const [visits, setVisits] = useState(initialVisits);
  const [q, setQ] = useState("");
  const [view, setView] = useState<ViewTab>("all");
  const [nowTs] = useState(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    setVisits(initialVisits);
  }, [initialVisits]);

  const historyVisit = useMemo(
    () => (historyId ? visits.find((v) => v.id === historyId) ?? null : null),
    [historyId, visits],
  );

  const rescheduleVisit = useMemo(
    () => (rescheduleId ? visits.find((v) => v.id === rescheduleId) ?? null : null),
    [rescheduleId, visits],
  );

  const stats = useMemo(() => {
    const now = nowTs;
    const upcoming = visits.filter(
      (v) => new Date(v.scheduled_at).getTime() >= now && !["completed", "no_show"].includes(v.status ?? ""),
    );
    const done = visits.filter((v) => v.status === "completed" || Boolean(v.completed_at));
    return { upcoming: upcoming.length, done: done.length, total: visits.length };
  }, [visits, nowTs]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return visits;
    return visits.filter((v) => {
      const blob = `${v.lead_name ?? ""} ${v.lead_phone ?? ""} ${v.project_name ?? ""} ${v.lead_id}`.toLowerCase();
      return blob.includes(s);
    });
  }, [visits, q]);

  const scoped = useMemo(() => {
    const now = nowTs;
    if (view === "upcoming") {
      return filtered.filter(
        (v) => new Date(v.scheduled_at).getTime() >= now && !["completed", "no_show"].includes(v.status ?? ""),
      );
    }
    if (view === "past") {
      return filtered.filter(
        (v) =>
          v.status === "completed" ||
          v.status === "no_show" ||
          Boolean(v.completed_at) ||
          isPast(new Date(v.scheduled_at)),
      );
    }
    return filtered;
  }, [filtered, view, nowTs]);

  async function runAction(
    visitId: string,
    action: "complete" | "no_show" | "reschedule" | "demo_no_show",
    scheduled_at?: string,
  ) {
    setBusyId(visitId);
    setPendingAction(action);
    try {
      const res = await fetch(`/api/dashboard/site-visits/${visitId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, scheduled_at, send_message: action !== "complete" }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        message_sent?: boolean;
        scheduled_at?: string;
        reschedule_count?: number;
        reschedule_history?: RescheduleHistoryEntry[];
      };
      if (!res.ok || !data.ok) throw new Error(data.message ?? "Action failed");

      setVisits((prev) =>
        prev.map((v) => {
          if (v.id !== visitId) return v;
          if (action === "complete") return { ...v, status: "completed", completed_at: new Date().toISOString() };
          if (action === "no_show" || action === "demo_no_show") return { ...v, status: "no_show" };
          if (action === "reschedule" && scheduled_at) {
            return {
              ...v,
              status: "confirmed",
              scheduled_at: data.scheduled_at ?? scheduled_at,
              reschedule_count: data.reschedule_count ?? (v.reschedule_count ?? 0) + 1,
              reschedule_history: data.reschedule_history ?? v.reschedule_history ?? [],
            };
          }
          return v;
        }),
      );

      const msg =
        action === "no_show" || action === "demo_no_show"
          ? data.message_sent
            ? "Marked no-show — Vaani sent reschedule message on WhatsApp."
            : "Marked no-show."
          : action === "reschedule"
            ? "Visit rescheduled — lead notified on WhatsApp."
            : "Visit marked complete.";
      setToast(msg);
      router.refresh();
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusyId(null);
      setPendingAction(null);
      setRescheduleId(null);
    }
  }

  const tabBtn = (key: ViewTab, label: string, count: number) => (
    <button
      key={key}
      type="button"
      onClick={() => setView(key)}
      className={cn(
        "rounded-full border px-3.5 py-1.5 text-[12px] font-medium transition-colors",
        view === key
          ? "border-violet-500/50 bg-violet-500/15 text-violet-100"
          : "border-transparent text-neutral-500 hover:bg-white/[0.08] hover:text-neutral-100",
      )}
    >
      {label}
      <span className="ml-1 tabular-nums text-neutral-500">{count}</span>
    </button>
  );

  const actionBtn = (
    visitId: string,
    action: "complete" | "no_show" | "reschedule" | "demo_no_show",
    label: string,
    icon: ReactNode,
    className: string,
  ) => {
    const loading = busyId === visitId && pendingAction === action;
    return (
      <button
        type="button"
        disabled={Boolean(busyId)}
        onClick={() => {
          if (action === "reschedule") {
            setRescheduleId(visitId);
            return;
          }
          void runAction(visitId, action);
        }}
        className={cn(
          BTN_BASE,
          className,
        )}
      >
        {loading ? <Loader2 className="size-3 animate-spin" /> : icon}
        {label}
      </button>
    );
  };

  return (
    <div className="space-y-5 sm:space-y-8">
      {toast ? (
        <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-3 text-[13px] text-violet-100">
          {toast}
          <button type="button" className="ml-3 text-[11px] text-violet-300 underline" onClick={() => setToast(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
        {[
          { label: "Upcoming", value: stats.upcoming, hint: "Scheduled ahead", accent: "text-violet-200" },
          { label: "Completed", value: stats.done, hint: "Logged in CRM", accent: "text-emerald-200" },
          { label: "Total in view", value: stats.total, hint: "Pulled live from workspace", accent: "text-sky-200" },
        ].map((c) => (
          <div
            key={c.label}
            className="rounded-2xl border border-white/[0.1] bg-gradient-to-b from-[#151515] to-[#0c0c0c] p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)] ring-1 ring-white/[0.04]"
          >
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-500">{c.label}</p>
            <p className={cn("mt-2 text-[34px] font-light tabular-nums text-white", c.accent)}>{c.value}</p>
            <p className="mt-1 text-[11px] text-neutral-500">{c.hint}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-3">
          <div>
            <h2 className="text-[15px] font-medium text-white">Schedule</h2>
            <p className="mt-1 text-[12px] text-neutral-500">
              Mark complete, no-show, or reschedule — Vaani can notify the lead on WhatsApp.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {tabBtn("all", "All", filtered.length)}
            {tabBtn(
              "upcoming",
              "Upcoming",
              filtered.filter(
                (v) => new Date(v.scheduled_at).getTime() >= nowTs && !["completed", "no_show"].includes(v.status ?? ""),
              ).length,
            )}
            {tabBtn(
              "past",
              "Past",
              filtered.filter(
                (v) =>
                  v.status === "completed" ||
                  v.status === "no_show" ||
                  Boolean(v.completed_at) ||
                  isPast(new Date(v.scheduled_at)),
              ).length,
            )}
          </div>
        </div>
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search lead, phone, project…"
          className="h-11 max-w-md rounded-xl border-neutral-700 bg-[#141414] text-white placeholder:text-neutral-600 focus-visible:border-violet-500/50 focus-visible:ring-violet-500/20"
        />
      </div>

      <div className="overflow-x-auto rounded-2xl border border-white/[0.1] bg-[#0a0a0a] ring-1 ring-white/[0.05]">
        <div
          className={cn(
            "hidden min-w-[820px] border-b border-white/[0.08] bg-[#101010] px-4 py-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-500 md:grid md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_7rem_minmax(0,1fr)] md:gap-x-5",
          )}
        >
          <span className="md:pl-0">Lead &amp; project</span>
          <span>When</span>
          <span className="text-center">Status</span>
          <span className="text-center">Actions</span>
        </div>
        <ul className="min-w-[820px] divide-y divide-white/[0.06]">
          {scoped.length === 0 ? (
            <li className="px-4 py-14 text-center text-[13px] text-neutral-500">No site visits in this tab.</li>
          ) : (
            scoped.map((v) => {
              const at = new Date(v.scheduled_at);
              const past = isPast(at) && v.status !== "completed";
              const chatHref = buildConversationsPath(v.lead_id, "all");
              const st = String(v.status ?? "confirmed").toLowerCase();
              const isDone = st === "completed";
              const isNoShow = st === "no_show";
              const canComplete = !isDone && !isNoShow;
              const canNoShow = !isDone && !isNoShow;
              const canReschedule = !isDone;
              const canDemoNoShow = past && !isDone;
              return (
                <li key={v.id} className="px-4 py-4 transition-colors hover:bg-white/[0.03]">
                  <div className={cn("flex flex-col gap-4", TABLE_GRID)}>
                    <div className="min-w-0 md:col-start-1">
                      <p className="truncate text-[14px] font-medium text-white">{v.lead_name ?? "Lead"}</p>
                      <p className="truncate text-[12px] text-neutral-500">{v.lead_phone ?? "—"}</p>
                      <p className="mt-1 flex items-center gap-1.5 truncate text-[12px] text-neutral-400">
                        <MapPin className="size-3.5 shrink-0 text-violet-400/90" />
                        {v.project_name ?? "Project TBD"}
                      </p>
                    </div>
                    <div className="min-w-0 md:col-start-2">
                      <p className="text-[13px] font-medium leading-snug text-neutral-200">
                        {formatSiteVisitIst(v.scheduled_at)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-neutral-500">
                        {formatDistanceToNow(at, { addSuffix: true })}
                      </p>
                      {typeof v.reschedule_count === "number" && v.reschedule_count > 0 ? (
                        <button
                          type="button"
                          onClick={() => setHistoryId(v.id)}
                          className="mt-2 inline-flex items-center gap-1 rounded-md border border-sky-500/25 bg-sky-500/8 px-2 py-1 text-[11px] font-medium text-sky-200 transition-colors hover:border-sky-400/40 hover:bg-sky-500/14"
                        >
                          <History className="size-3 shrink-0 opacity-80" />
                          Rescheduled {v.reschedule_count}×
                        </button>
                      ) : null}
                    </div>
                    <div className="flex flex-col items-center justify-center text-center md:col-start-3 md:w-full">
                      <span
                        className={cn(
                          "inline-flex min-w-[5.25rem] items-center justify-center rounded-full border px-3 py-1 text-[11px] font-medium whitespace-nowrap",
                          statusClass(v.status, past),
                        )}
                      >
                        {statusLabel(v.status)}
                      </span>
                      {typeof v.lead_rating === "number" ? (
                        <p className="mt-1 text-[11px] text-neutral-500">Rating {v.lead_rating}/5</p>
                      ) : null}
                    </div>
                    <div className="flex justify-center md:col-start-4 md:w-full">
                      <div className="inline-flex max-w-full flex-col items-center gap-0 overflow-hidden rounded-lg border border-white/[0.08] bg-[#0d0d0d] sm:flex-row sm:items-stretch">
                        <div className="flex items-center justify-center gap-1 border-b border-white/[0.06] p-1 sm:border-b-0 sm:border-r">
                          <Link
                            href={chatHref}
                            className={cn(
                              BTN_BASE,
                              "border-transparent bg-transparent text-violet-200 hover:bg-violet-500/12",
                            )}
                          >
                            <MessageCircle className="size-3.5 shrink-0" />
                            Chat
                          </Link>
                          {v.maps_link ? (
                            <a
                              href={v.maps_link}
                              target="_blank"
                              rel="noreferrer"
                              className={cn(
                                BTN_BASE,
                                "border-transparent bg-transparent text-neutral-300 hover:bg-white/[0.06]",
                              )}
                            >
                              Maps
                              <ExternalLink className="size-3 shrink-0 opacity-70" />
                            </a>
                          ) : null}
                        </div>
                        {canComplete || canNoShow || canReschedule || canDemoNoShow ? (
                          <div className="flex flex-wrap items-center justify-center gap-1 p-1">
                            {canComplete
                              ? actionBtn(
                                  v.id,
                                  "complete",
                                  "Complete",
                                  <CheckCircle2 className="size-3.5 shrink-0" />,
                                  "border-transparent text-emerald-200 hover:bg-emerald-500/12",
                                )
                              : null}
                            {canNoShow
                              ? actionBtn(
                                  v.id,
                                  "no_show",
                                  "No show",
                                  <UserX className="size-3.5 shrink-0" />,
                                  "border-transparent text-red-200 hover:bg-red-500/12",
                                )
                              : null}
                            {canReschedule
                              ? actionBtn(
                                  v.id,
                                  "reschedule",
                                  "Reschedule",
                                  <CalendarPlus className="size-3.5 shrink-0" />,
                                  "border-transparent text-sky-200 hover:bg-sky-500/12",
                                )
                              : null}
                            {canDemoNoShow
                              ? actionBtn(
                                  v.id,
                                  "demo_no_show",
                                  v.no_show_message_sent ? "Re-send" : "Demo",
                                  <MessageCircle className="size-3.5 shrink-0" />,
                                  "border-transparent text-amber-200 hover:bg-amber-500/12",
                                )
                              : null}
                          </div>
                        ) : (
                          <div className="hidden p-1 sm:block sm:min-w-[1px]" aria-hidden />
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })
          )}
        </ul>
      </div>

      <VisitRescheduleHistorySheet
        open={Boolean(historyId)}
        leadName={historyVisit?.lead_name}
        currentScheduledAt={historyVisit?.scheduled_at}
        rescheduleCount={historyVisit?.reschedule_count}
        history={historyVisit?.reschedule_history ?? []}
        onClose={() => setHistoryId(null)}
      />

      <VisitReschedulePicker
        open={Boolean(rescheduleId)}
        initialTimestamp={
          rescheduleVisit ? new Date(rescheduleVisit.scheduled_at).getTime() : null
        }
        leadName={rescheduleVisit?.lead_name}
        busy={busyId === rescheduleId}
        onClose={() => setRescheduleId(null)}
        onConfirm={(iso) => {
          if (!rescheduleId) return;
          void runAction(rescheduleId, "reschedule", iso);
        }}
      />
    </div>
  );
}
