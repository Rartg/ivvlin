"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { format, formatDistanceToNow, isPast } from "date-fns";
import { ExternalLink, MapPin, CalendarClock, MessageCircle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { buildConversationsPath } from "@/lib/conversations/inbox-filter";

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
};

type Props = {
  visits: SiteVisitRow[];
};

type ViewTab = "all" | "upcoming" | "past";

export default function SiteVisitsClient({ visits }: Props) {
  const [q, setQ] = useState("");
  const [view, setView] = useState<ViewTab>("all");
  const [nowTs] = useState(() => Date.now());

  const stats = useMemo(() => {
    const now = nowTs;
    const upcoming = visits.filter((v) => new Date(v.scheduled_at).getTime() >= now && v.status !== "completed");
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
      return filtered.filter((v) => new Date(v.scheduled_at).getTime() >= now && v.status !== "completed");
    }
    if (view === "past") {
      return filtered.filter((v) => v.status === "completed" || Boolean(v.completed_at) || isPast(new Date(v.scheduled_at)));
    }
    return filtered;
  }, [filtered, view, nowTs]);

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

  return (
    <div className="space-y-5 sm:space-y-8">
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
            <p className="mt-1 text-[12px] text-neutral-500">Site visits from Vaani and CRM — filter without losing contrast on dark UI.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {tabBtn("all", "All", filtered.length)}
            {tabBtn(
              "upcoming",
              "Upcoming",
              filtered.filter((v) => new Date(v.scheduled_at).getTime() >= nowTs && v.status !== "completed").length,
            )}
            {tabBtn(
              "past",
              "Past",
              filtered.filter((v) => v.status === "completed" || Boolean(v.completed_at) || isPast(new Date(v.scheduled_at))).length,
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

      <div className="overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0a0a0a] ring-1 ring-white/[0.05]">
        <div className="grid grid-cols-[1.15fr_1fr_0.9fr_auto] gap-3 border-b border-white/[0.08] bg-[#101010] px-4 py-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-500 max-md:hidden">
          <span>Lead &amp; project</span>
          <span>When</span>
          <span>Status</span>
          <span className="text-right">Actions</span>
        </div>
        <ul className="divide-y divide-white/[0.06]">
          {scoped.length === 0 ? (
            <li className="px-4 py-14 text-center text-[13px] text-neutral-500">No site visits in this tab.</li>
          ) : (
            scoped.map((v) => {
              const at = new Date(v.scheduled_at);
              const past = isPast(at) && v.status !== "completed";
              const chatHref = buildConversationsPath(v.lead_id, "all");
              return (
                <li key={v.id} className="px-4 py-4 transition-colors hover:bg-white/[0.03]">
                  <div className="flex flex-col gap-3 md:grid md:grid-cols-[1.15fr_1fr_0.9fr_auto] md:items-center md:gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-medium text-white">{v.lead_name ?? "Lead"}</p>
                      <p className="truncate text-[12px] text-neutral-500">{v.lead_phone ?? "—"}</p>
                      <p className="mt-1 flex items-center gap-1.5 truncate text-[12px] text-neutral-400">
                        <MapPin className="size-3.5 shrink-0 text-violet-400/90" />
                        {v.project_name ?? "Project TBD"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-[13px] text-neutral-300">
                      <CalendarClock className="size-4 shrink-0 text-neutral-600" />
                      <span>
                        {format(at, "EEE, d MMM · h:mm a")}{" "}
                        <span className="text-[11px] text-neutral-600">
                          ({formatDistanceToNow(at, { addSuffix: true })})
                        </span>
                      </span>
                    </div>
                    <div>
                      <span
                        className={cn(
                          "inline-flex rounded-full border px-2.5 py-1 text-[11px] font-medium capitalize",
                          v.status === "completed"
                            ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-100"
                            : past
                              ? "border-amber-500/35 bg-amber-500/12 text-amber-100"
                              : "border-violet-500/35 bg-violet-500/12 text-violet-100",
                        )}
                      >
                        {(v.status ?? "scheduled").replace(/_/g, " ")}
                      </span>
                      {typeof v.lead_rating === "number" ? (
                        <p className="mt-1 text-[11px] text-neutral-500">Rating {v.lead_rating}/5</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Link
                        href={chatHref}
                        className="inline-flex items-center gap-1 rounded-lg border border-violet-500/35 bg-violet-500/10 px-3 py-1.5 text-[11px] font-medium text-violet-100 hover:border-violet-400/50 hover:bg-violet-500/18"
                      >
                        <MessageCircle className="size-3.5 shrink-0" />
                        Open chat
                      </Link>
                      {v.maps_link ? (
                        <a
                          href={v.maps_link}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.06] px-3 py-1.5 text-[11px] font-medium text-neutral-100 hover:border-white/20 hover:bg-white/10"
                        >
                          Maps <ExternalLink className="size-3 shrink-0 opacity-80" />
                        </a>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
}
