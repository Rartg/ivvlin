"use client";

import { useMemo, useState } from "react";
import { FileDown, TrendingDown, TrendingUp } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { LeadReportsData, MonthlyReportRow } from "@/lib/dashboard/lead-reports";
import { downloadMonthlyReportPdf, downloadWeeklyReportPdf } from "@/lib/dashboard/generate-lead-report-pdf";
import { cn } from "@/lib/utils";

type Props = { data: LeadReportsData };

function MetricCard({ label, value, sub }: { label: string; value: string | number; sub?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-[#E8E8E8] bg-white p-4 shadow-sm">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#888888]">{label}</p>
      <p className="mt-2 text-[24px] font-semibold tabular-nums text-[#0A0A0A]">{value}</p>
      {sub ? <p className="mt-1 text-[11px] text-[#888888]">{sub}</p> : null}
    </div>
  );
}

function DeltaBadge({ current, previous }: { current: number; previous: number }) {
  const delta = previous > 0 ? Math.round(((current - previous) / previous) * 100) : current > 0 ? 100 : 0;
  const up = delta >= 0;
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium", up ? "text-[#16a34a]" : "text-[#dc2626]")}>
      {up ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
      {delta > 0 ? "+" : ""}
      {delta}% vs last period
    </span>
  );
}

export default function LeadReportsClient({ data }: Props) {
  const current = useMemo(() => data.monthly.find((m) => m.isCurrent) ?? data.monthly[0], [data.monthly]);
  const previous = useMemo(() => {
    const idx = data.monthly.findIndex((m) => m.isCurrent);
    return idx >= 0 ? data.monthly[idx + 1] ?? null : data.monthly[1] ?? null;
  }, [data.monthly]);

  const [pdfPeriod, setPdfPeriod] = useState(current?.periodKey ?? "");

  const monthlyChart = useMemo(
    () =>
      [...data.monthly].reverse().map((r) => ({
        name: r.label.split("–")[0]?.trim() ?? r.label,
        leads: r.leads,
        visits: r.siteVisits,
        qualified: r.qualified,
      })),
    [data.monthly],
  );

  const weeklyChart = useMemo(
    () =>
      data.weekly.map((w) => ({
        name: w.label.split("–")[0]?.trim() ?? w.label,
        leads: w.leads,
        visits: w.siteVisits,
        engaged: w.engaged,
      })),
    [data.weekly],
  );

  const selectedPeriod = data.monthly.find((m) => m.periodKey === pdfPeriod) ?? current;

  return (
    <div className="space-y-8">
      {current ? (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-[#0A0A0A]">Current billing period</h2>
              <p className="text-[12px] text-[#888888]">{data.currentPeriodLabel} · resets {data.nextResetLabel}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={pdfPeriod}
                onChange={(e) => setPdfPeriod(e.target.value)}
                className="rounded-xl border border-[#E8E8E8] bg-white px-3 py-2 text-[12px] text-[#0A0A0A]"
              >
                {data.monthly.map((m) => (
                  <option key={m.periodKey} value={m.periodKey}>
                    {m.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => downloadMonthlyReportPdf(data, data.businessName, selectedPeriod)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0A0A0A] px-4 py-2 text-[12px] font-medium text-white"
              >
                <FileDown size={14} />
                Monthly PDF
              </button>
              <button
                type="button"
                onClick={() => downloadWeeklyReportPdf(data, data.businessName)}
                className="inline-flex items-center gap-2 rounded-xl border border-[#E8E8E8] bg-white px-4 py-2 text-[12px] font-medium text-[#0A0A0A]"
              >
                <FileDown size={14} />
                Weekly PDF
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label="Credits used"
              value={`${current.leads} / ${data.monthlyLimit}`}
              sub={`${current.creditsRemaining} left`}
            />
            <MetricCard
              label="Site visits"
              value={current.siteVisits}
              sub={previous ? <DeltaBadge current={current.siteVisits} previous={previous.siteVisits} /> : `${current.conversionPct}% conv.`}
            />
            <MetricCard label="Qualified" value={current.qualified} sub={`${current.engaged} engaged`} />
            <MetricCard
              label="Hot / Warm"
              value={`${current.hot} / ${current.warm}`}
              sub={current.extraBillable > 0 ? `${current.extraBillable} extra billable` : "Within plan"}
            />
          </div>
        </section>
      ) : null}

      <section className="space-y-4 rounded-2xl border border-[#E8E8E8] bg-white p-5 shadow-sm">
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[#888888]">Monthly performance</h2>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyChart}>
              <CartesianGrid stroke="#F4F4F2" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#888" }} />
              <YAxis tick={{ fontSize: 10, fill: "#888" }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="leads" fill="#0A0A0A" name="Leads" radius={[4, 4, 0, 0]} />
              <Bar dataKey="visits" fill="#BBBBBB" name="Site visits" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[12px]">
            <thead className="border-b border-[#E8E8E8] text-[10px] uppercase tracking-[0.12em] text-[#888888]">
              <tr>
                <th className="px-3 py-2 font-medium">Period</th>
                <th className="px-3 py-2 font-medium">Leads</th>
                <th className="px-3 py-2 font-medium">Hot</th>
                <th className="px-3 py-2 font-medium">Warm</th>
                <th className="px-3 py-2 font-medium">Qualified</th>
                <th className="px-3 py-2 font-medium">Visits</th>
                <th className="px-3 py-2 font-medium">Conv.</th>
                <th className="px-3 py-2 font-medium">Extra</th>
              </tr>
            </thead>
            <tbody>
              {data.monthly.map((row: MonthlyReportRow) => (
                <tr key={row.periodKey} className="border-b border-[#F4F4F2]">
                  <td className="px-3 py-2.5 font-medium text-[#0A0A0A]">
                    {row.label}
                    {row.isCurrent ? (
                      <span className="ml-2 rounded-full bg-[#F4F4F2] px-2 py-0.5 text-[9px]">Current</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">{row.leads}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.hot}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.warm}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.qualified}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.siteVisits}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.conversionPct}%</td>
                  <td className="px-3 py-2.5 tabular-nums text-[#dc2626]">
                    {row.extraBillable > 0 ? row.extraBillable : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-[#E8E8E8] bg-white p-5 shadow-sm">
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[#888888]">Weekly breakdown (last 8 weeks)</h2>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={weeklyChart}>
              <CartesianGrid stroke="#F4F4F2" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#888" }} />
              <YAxis tick={{ fontSize: 10, fill: "#888" }} />
              <Tooltip />
              <Legend />
              <Line type="monotone" dataKey="leads" stroke="#0A0A0A" strokeWidth={2} dot={false} name="Leads" />
              <Line type="monotone" dataKey="visits" stroke="#BBBBBB" strokeWidth={2} dot={false} name="Site visits" />
              <Line type="monotone" dataKey="engaged" stroke="#16a34a" strokeWidth={2} dot={false} name="Engaged" />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[12px]">
            <thead className="border-b border-[#E8E8E8] text-[10px] uppercase tracking-[0.12em] text-[#888888]">
              <tr>
                <th className="px-3 py-2 font-medium">Week</th>
                <th className="px-3 py-2 font-medium">Leads</th>
                <th className="px-3 py-2 font-medium">Engaged</th>
                <th className="px-3 py-2 font-medium">Qualified</th>
                <th className="px-3 py-2 font-medium">Hot</th>
                <th className="px-3 py-2 font-medium">Warm</th>
                <th className="px-3 py-2 font-medium">Visits</th>
                <th className="px-3 py-2 font-medium">Conv.</th>
              </tr>
            </thead>
            <tbody>
              {data.weekly.map((row) => (
                <tr key={row.weekKey} className="border-b border-[#F4F4F2]">
                  <td className="px-3 py-2.5 font-medium text-[#0A0A0A]">{row.label}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.leads}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.engaged}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.qualified}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.hot}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.warm}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.siteVisits}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.conversionPct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
