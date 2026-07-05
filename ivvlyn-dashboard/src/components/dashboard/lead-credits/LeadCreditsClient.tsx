"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, MessageCircle } from "lucide-react";
import type { LeadCreditMonth, LeadCreditsReport } from "@/lib/dashboard/lead-credits-history";
import RelativeTime from "@/components/ui/relative-time";
import LeadStatusPill from "@/components/dashboard/LeadStatusPill";
import { buildConversationsPath } from "@/lib/conversations/inbox-filter";
import { cn } from "@/lib/utils";

type Props = {
  report: LeadCreditsReport;
  initialMonthKey?: string;
};

function pctUsed(used: number, limit: number) {
  if (limit <= 0) return 0;
  return Math.min(Math.round((used / limit) * 100), 100);
}

function stageLabel(stage: string | null) {
  if (!stage) return "—";
  return stage.replace(/_/g, " ");
}

function MonthPanel({ month, defaultOpen }: { month: LeadCreditMonth; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    setOpen(defaultOpen);
  }, [defaultOpen, month.monthKey]);
  const usedPct = pctUsed(month.leadsUsed, month.creditsLimit);

  return (
    <section className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] backdrop-blur-xl">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start justify-between gap-4 px-4 py-4 text-left transition-colors hover:bg-white/[0.03] sm:px-5"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-semibold text-white">{month.monthLabel}</h2>
            {month.isCurrentMonth ? (
              <span className="rounded-full border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-violet-200">
                Current
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-[12px] text-[#9ca3af]">
            {month.leadsUsed} / {month.creditsLimit} credits used · {month.creditsRemaining} left
            {!month.isCurrentMonth && month.unusedCredits > 0 ? " (reset next month)" : ""}
          </p>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 text-[11px]">
            <span className="rounded-full border border-violet-400/35 bg-violet-500/15 px-2 py-0.5 font-medium text-violet-200">
              {month.qualifiedCount} Vaani qualified
            </span>
            {month.hotCount > 0 ? (
              <span className="rounded-full border border-[#FF6B35]/40 bg-[#FF6B35]/15 px-2 py-0.5 font-medium text-[#FF8A5C]">
                {month.hotCount} high-intent
              </span>
            ) : null}
            <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-200">
              {month.siteVisitsFromLeads} site visit{month.siteVisitsFromLeads === 1 ? "" : "s"}
            </span>
            {month.extraBillable > 0 ? (
              <span className="text-amber-300">{month.extraBillable} over quota (billable)</span>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <div className="hidden text-right sm:block">
            <p className="text-[18px] font-semibold tabular-nums text-white">{usedPct}%</p>
            <p className="text-[10px] uppercase tracking-wide text-[#666]">used</p>
          </div>
          <ChevronDown
            size={18}
            className={cn("text-[#777] transition-transform", open ? "rotate-180" : "")}
            aria-hidden
          />
        </div>
      </button>

      <div className="px-4 pb-1 sm:px-5">
        <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              month.extraBillable > 0 ? "bg-red-500" : usedPct >= 80 ? "bg-amber-500" : "bg-violet-500",
            )}
            style={{ width: `${Math.min((month.leadsUsed / month.creditsLimit) * 100, 100)}%` }}
          />
        </div>
      </div>

      {open ? (
        <div className="border-t border-white/10 px-2 py-3 sm:px-4">
          {month.leads.length === 0 ? (
            <p className="px-2 py-6 text-center text-[13px] text-[#666]">No leads captured this month.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-[12px]">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] uppercase tracking-[0.12em] text-[#666]">
                    <th className="px-2 py-2 font-medium">Lead</th>
                    <th className="px-2 py-2 font-medium">Score</th>
                    <th className="px-2 py-2 font-medium">Stage</th>
                    <th className="px-2 py-2 font-medium">Vaani outcome</th>
                    <th className="px-2 py-2 font-medium">Site visit</th>
                    <th className="px-2 py-2 font-medium">Captured</th>
                    <th className="px-2 py-2 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {month.leads.map((lead) => (
                    <tr key={lead.lead_id} className="border-b border-white/5 last:border-0">
                      <td className="px-2 py-2.5">
                        <p className="font-medium text-white">{lead.name ?? "Lead"}</p>
                        <p className="text-[11px] text-[#777]">{lead.phone ?? lead.lead_id}</p>
                      </td>
                      <td className="px-2 py-2.5 tabular-nums text-[#ccc]">{lead.score ?? "—"}</td>
                      <td className="px-2 py-2.5 capitalize text-[#aaa]">{stageLabel(lead.stage)}</td>
                      <td className="px-2 py-2.5">
                        <div className="flex flex-col items-start gap-1">
                          <LeadStatusPill status={lead.display_status} compact />
                          {lead.vaani_qualified ? (
                            <span className="text-[9px] text-violet-300/90">Qualified</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-2 py-2.5">
                        {lead.site_visit_booked ? (
                          <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-200">
                            Booked
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#666]">—</span>
                        )}
                      </td>
                      <td className="px-2 py-2.5 whitespace-nowrap text-[#888]">
                        <RelativeTime at={lead.created_at} />
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <Link
                          href={buildConversationsPath(lead.lead_id, "all")}
                          className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-[#ddd] hover:border-white/25 hover:text-white"
                        >
                          <MessageCircle size={12} />
                          Inbox
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}

export default function LeadCreditsClient({ report, initialMonthKey }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const current = useMemo(
    () => report.months.find((m) => m.isCurrentMonth) ?? report.months[0] ?? null,
    [report.months],
  );

  const selectedKey = useMemo(() => {
    const fromUrl = searchParams.get("month");
    if (fromUrl && report.months.some((m) => m.monthKey === fromUrl)) return fromUrl;
    if (initialMonthKey && report.months.some((m) => m.monthKey === initialMonthKey)) {
      return initialMonthKey;
    }
    return current?.monthKey ?? report.months[0]?.monthKey ?? "";
  }, [searchParams, report.months, initialMonthKey, current?.monthKey]);

  const selected = useMemo(
    () => report.months.find((m) => m.monthKey === selectedKey) ?? current,
    [report.months, selectedKey, current],
  );

  function onMonthChange(monthKey: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("month", monthKey);
    router.push(`/dashboard/lead-credits?${params.toString()}`, { scroll: false });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#666]">View month</p>
          <label className="mt-1.5 block">
            <span className="sr-only">Select billing month</span>
            <select
              value={selectedKey}
              onChange={(e) => onMonthChange(e.target.value)}
              className="w-full min-w-[200px] rounded-xl border border-white/15 bg-[#141414] px-3 py-2.5 text-[14px] font-medium text-white outline-none ring-violet-500/40 focus:border-violet-400/50 focus:ring-2 sm:w-auto"
            >
              {report.months.map((month) => (
                <option key={month.monthKey} value={month.monthKey}>
                  {month.monthLabel}
                  {month.isCurrentMonth ? " (current)" : ""}
                  {` — ${month.leadsUsed} leads`}
                </option>
              ))}
            </select>
          </label>
        </div>
        {selected ? (
          <p className="text-[12px] text-[#888]">
            Showing <span className="font-medium text-[#ccc]">{selected.monthLabel}</span>
            {selected.isCurrentMonth ? " · current billing month" : " · past month"}
          </p>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#666]">
            Lead credits ({selected?.monthLabel ?? "this month"})
          </p>
          <p className="mt-2 text-[22px] font-semibold tabular-nums text-white">
            {selected?.leadsUsed ?? 0}
            <span className="text-[14px] font-normal text-[#888]"> / {report.monthlyLimit}</span>
          </p>
          <p className="mt-1 text-[11px] text-[#888]">{selected?.creditsRemaining ?? report.monthlyLimit} remaining</p>
        </div>
        <div className="rounded-2xl border border-violet-500/25 bg-violet-500/[0.08] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-violet-300/80">
            Vaani qualified ({selected?.monthLabel ?? "this month"})
          </p>
          <p className="mt-2 text-[22px] font-semibold tabular-nums text-white">{selected?.qualifiedCount ?? 0}</p>
          <p className="mt-1 text-[11px] text-[#a78bfa]">Score ≥ 50 or progressed by Vaani</p>
        </div>
        <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.06] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-emerald-300/80">
            Site visits ({selected?.monthLabel ?? "this month"})
          </p>
          <p className="mt-2 text-[22px] font-semibold tabular-nums text-white">{selected?.siteVisitsFromLeads ?? 0}</p>
          <p className="mt-1 text-[11px] text-[#888]">From leads captured in this month</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#666]">All-time leads</p>
          <p className="mt-2 text-[22px] font-semibold tabular-nums text-white">{report.totalLeadsAllTime}</p>
          <p className="mt-1 text-[11px] text-[#888]">Since {report.subscriptionLabel}</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#666]">Sales-ready (all time)</p>
          <p className="mt-2 text-[22px] font-semibold tabular-nums text-white">{report.totalQualifiedAllTime}</p>
          <p className="mt-1 text-[11px] text-[#888]">
            {report.totalHotAllTime} high-intent · {report.planName}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#666]">All-time site visits</p>
          <p className="mt-2 text-[22px] font-semibold tabular-nums text-white">{report.totalSiteVisitsAllTime}</p>
          <p className="mt-1 text-[11px] text-[#888]">Visits booked across subscription</p>
        </div>
      </div>

      <div className="rounded-2xl border border-violet-500/20 bg-violet-500/[0.06] px-4 py-3 text-[12px] leading-relaxed text-[#c4b5fd]">
        Each billing period includes up to <strong className="font-medium text-violet-100">{report.monthlyLimit} lead credits</strong>.
        Unused credits reset on the <strong className="font-medium text-violet-100">23rd</strong> — they do not roll over.{" "}
        <strong className="font-medium text-violet-100">Vaani qualified</strong> means Vaani scored the lead 50+ or moved them past first contact.
        Leads beyond {report.monthlyLimit} are extra billable — see <a href="/dashboard/reports" className="underline">Reports</a>.
      </div>

      <div className="space-y-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#666]">Monthly history</h2>
        {report.months.map((month) => (
          <MonthPanel
            key={month.monthKey}
            month={month}
            defaultOpen={month.monthKey === selectedKey}
          />
        ))}
      </div>
    </div>
  );
}
