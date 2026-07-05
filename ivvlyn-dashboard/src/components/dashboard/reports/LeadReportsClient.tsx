"use client";

import { useMemo, useState } from "react";
import { Download, TrendingDown, TrendingUp } from "lucide-react";
import type { LeadReportsData, MonthlyReportRow } from "@/lib/dashboard/lead-reports";
import { cn } from "@/lib/utils";

type Props = { data: LeadReportsData };

function MetricCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="rounded-2xl border border-[#E8E8E8] bg-white p-4 shadow-sm">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#888888]">{label}</p>
      <p className="mt-2 text-[24px] font-semibold tabular-nums text-[#0A0A0A]">{value}</p>
      {sub ? <p className="mt-1 text-[11px] text-[#888888]">{sub}</p> : null}
    </div>
  );
}

function CompareBar({ current, previous, label }: { current: number; previous: number; label: string }) {
  const max = Math.max(current, previous, 1);
  const delta = previous > 0 ? Math.round(((current - previous) / previous) * 100) : current > 0 ? 100 : 0;
  const up = delta >= 0;
  return (
    <div className="rounded-xl border border-[#E8E8E8] bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] font-medium text-[#0A0A0A]">{label}</p>
        <span
          className={cn(
            "inline-flex items-center gap-1 text-[11px] font-medium",
            up ? "text-[#16a34a]" : "text-[#dc2626]",
          )}
        >
          {up ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
          {delta > 0 ? "+" : ""}
          {delta}%
        </span>
      </div>
      <div className="mt-3 space-y-2">
        <div>
          <div className="mb-1 flex justify-between text-[10px] text-[#888888]">
            <span>This period</span>
            <span>{current}</span>
          </div>
          <div className="h-2 rounded-full bg-[#F4F4F2]">
            <div className="h-full rounded-full bg-[#0A0A0A]" style={{ width: `${(current / max) * 100}%` }} />
          </div>
        </div>
        <div>
          <div className="mb-1 flex justify-between text-[10px] text-[#888888]">
            <span>Previous</span>
            <span>{previous}</span>
          </div>
          <div className="h-2 rounded-full bg-[#F4F4F2]">
            <div className="h-full rounded-full bg-[#BBBBBB]" style={{ width: `${(previous / max) * 100}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}

function MonthlyChart({ rows }: { rows: MonthlyReportRow[] }) {
  const ordered = [...rows].reverse();
  const maxLeads = Math.max(...ordered.map((r) => r.leads), 1);
  return (
    <div className="rounded-2xl border border-[#E8E8E8] bg-white p-5 shadow-sm">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#888888]">Leads by billing period</p>
      <div className="mt-4 flex items-end gap-2 overflow-x-auto pb-1">
        {ordered.map((row) => (
          <div key={row.periodKey} className="flex min-w-[56px] flex-col items-center gap-2">
            <div className="flex h-28 w-10 items-end justify-center">
              <div
                className={cn("w-full rounded-t-md", row.isCurrent ? "bg-[#0A0A0A]" : "bg-[#BBBBBB]")}
                style={{ height: `${Math.max((row.leads / maxLeads) * 100, 4)}%` }}
                title={`${row.leads} leads`}
              />
            </div>
            <p className="max-w-[72px] text-center text-[9px] leading-tight text-[#888888]">
              {row.label.split("–")[0]?.trim() ?? row.label}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function LeadReportsClient({ data }: Props) {
  const [tab, setTab] = useState<"monthly" | "weekly">("monthly");
  const current = useMemo(() => data.monthly.find((m) => m.isCurrent) ?? data.monthly[0], [data.monthly]);
  const previous = useMemo(() => {
    const idx = data.monthly.findIndex((m) => m.isCurrent);
    return idx >= 0 ? data.monthly[idx + 1] ?? null : data.monthly[1] ?? null;
  }, [data.monthly]);

  const exportHref = `/api/dashboard/reports/export?granularity=${tab}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-xl border border-[#E8E8E8] bg-white p-1">
          {(["monthly", "weekly"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                "rounded-lg px-4 py-2 text-[12px] font-medium capitalize transition-colors",
                tab === t ? "bg-[#0A0A0A] text-white" : "text-[#555555] hover:text-[#0A0A0A]",
              )}
            >
              {t}
            </button>
          ))}
        </div>
        <a
          href={exportHref}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#E8E8E8] bg-white px-4 py-2.5 text-[12px] font-medium text-[#0A0A0A] shadow-sm hover:bg-[#FAFAF8]"
        >
          <Download size={14} />
          Export CSV
        </a>
      </div>

      {current ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Credits used"
            value={`${current.leads} / ${data.monthlyLimit}`}
            sub={`${current.creditsRemaining} left · resets ${data.nextResetLabel}`}
          />
          <MetricCard label="Site visits" value={current.siteVisits} sub={`${current.conversionPct}% conversion`} />
          <MetricCard label="Qualified" value={current.qualified} sub={`${current.engaged} engaged`} />
          <MetricCard
            label="Hot / Warm"
            value={`${current.hot} / ${current.warm}`}
            sub={current.extraBillable > 0 ? `${current.extraBillable} extra billable` : "Within plan"}
          />
        </div>
      ) : null}

      {tab === "monthly" ? (
        <>
          <MonthlyChart rows={data.monthly} />
          {current && previous ? (
            <div className="grid gap-3 md:grid-cols-2">
              <CompareBar current={current.leads} previous={previous.leads} label="Leads" />
              <CompareBar current={current.siteVisits} previous={previous.siteVisits} label="Site visits" />
              <CompareBar current={current.qualified} previous={previous.qualified} label="Qualified" />
              <CompareBar current={current.hot} previous={previous.hot} label="Hot leads" />
            </div>
          ) : null}
          <div className="overflow-hidden rounded-2xl border border-[#E8E8E8] bg-white shadow-sm">
            <table className="w-full text-left text-[12px]">
              <thead className="border-b border-[#E8E8E8] bg-[#FAFAF8] text-[10px] uppercase tracking-[0.12em] text-[#888888]">
                <tr>
                  <th className="px-4 py-3 font-medium">Period</th>
                  <th className="px-4 py-3 font-medium">Leads</th>
                  <th className="px-4 py-3 font-medium">Hot</th>
                  <th className="px-4 py-3 font-medium">Warm</th>
                  <th className="px-4 py-3 font-medium">Qualified</th>
                  <th className="px-4 py-3 font-medium">Visits</th>
                  <th className="px-4 py-3 font-medium">Conv.</th>
                  <th className="px-4 py-3 font-medium">Extra</th>
                </tr>
              </thead>
              <tbody>
                {data.monthly.map((row) => (
                  <tr key={row.periodKey} className="border-b border-[#F4F4F2] last:border-0">
                    <td className="px-4 py-3 font-medium text-[#0A0A0A]">
                      {row.label}
                      {row.isCurrent ? (
                        <span className="ml-2 rounded-full bg-[#F4F4F2] px-2 py-0.5 text-[9px] text-[#555555]">
                          Current
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{row.leads}</td>
                    <td className="px-4 py-3 tabular-nums">{row.hot}</td>
                    <td className="px-4 py-3 tabular-nums">{row.warm}</td>
                    <td className="px-4 py-3 tabular-nums">{row.qualified}</td>
                    <td className="px-4 py-3 tabular-nums">{row.siteVisits}</td>
                    <td className="px-4 py-3 tabular-nums">{row.conversionPct}%</td>
                    <td className="px-4 py-3 tabular-nums text-[#dc2626]">
                      {row.extraBillable > 0 ? row.extraBillable : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#E8E8E8] bg-white shadow-sm">
          <table className="w-full text-left text-[12px]">
            <thead className="border-b border-[#E8E8E8] bg-[#FAFAF8] text-[10px] uppercase tracking-[0.12em] text-[#888888]">
              <tr>
                <th className="px-4 py-3 font-medium">Week</th>
                <th className="px-4 py-3 font-medium">Leads</th>
                <th className="px-4 py-3 font-medium">Engaged</th>
                <th className="px-4 py-3 font-medium">Qualified</th>
                <th className="px-4 py-3 font-medium">Hot</th>
                <th className="px-4 py-3 font-medium">Warm</th>
                <th className="px-4 py-3 font-medium">Visits</th>
              </tr>
            </thead>
            <tbody>
              {data.weekly.map((row) => (
                <tr key={row.weekKey} className="border-b border-[#F4F4F2] last:border-0">
                  <td className="px-4 py-3 font-medium text-[#0A0A0A]">{row.label}</td>
                  <td className="px-4 py-3 tabular-nums">{row.leads}</td>
                  <td className="px-4 py-3 tabular-nums">{row.engaged}</td>
                  <td className="px-4 py-3 tabular-nums">{row.qualified}</td>
                  <td className="px-4 py-3 tabular-nums">{row.hot}</td>
                  <td className="px-4 py-3 tabular-nums">{row.warm}</td>
                  <td className="px-4 py-3 tabular-nums">{row.siteVisits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
