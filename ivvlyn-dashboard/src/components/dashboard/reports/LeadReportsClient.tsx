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

const chartGrid = "#1f1f1f";
const chartTick = "#888888";
const tooltipStyle = {
  backgroundColor: "#111111",
  border: "1px solid #333",
  borderRadius: 8,
  fontSize: 12,
  color: "#fff",
};

function MetricCard({ label, value, sub }: { label: string; value: string | number; sub?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-xl">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#888]">{label}</p>
      <p className="mt-2 text-[24px] font-semibold tabular-nums text-white">{value}</p>
      {sub ? <div className="mt-1 text-[11px] text-[#aaa]">{sub}</div> : null}
    </div>
  );
}

function DeltaBadge({ current, previous }: { current: number; previous: number }) {
  const delta = previous > 0 ? Math.round(((current - previous) / previous) * 100) : current > 0 ? 100 : 0;
  const up = delta >= 0;
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium", up ? "text-emerald-400" : "text-red-400")}>
      {up ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
      {delta > 0 ? "+" : ""}
      {delta}% vs last month
    </span>
  );
}

function DataTable({
  headers,
  rows,
}: {
  headers: string[];
  rows: Array<{ key: string; cells: React.ReactNode[] }>;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-[12px] text-[#ccc]">
        <thead className="border-b border-white/10 text-[10px] uppercase tracking-[0.12em] text-[#666]">
          <tr>
            {headers.map((h) => (
              <th key={h} className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-white/5 last:border-0">
              {row.cells.map((cell, i) => (
                <td key={i} className={cn("px-3 py-2.5 tabular-nums", i === 0 && "font-medium text-white")}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function LeadReportsClient({ data }: Props) {
  const monthly = data.monthly ?? [];
  const calendarMonthly = data.calendarMonthly ?? monthly;
  const weekly = data.weekly ?? [];
  const billingLabel = data.currentBillingMonthLabel ?? data.currentPeriodLabel ?? "Current period";

  const current = useMemo(() => monthly.find((m) => m.isCurrent) ?? monthly[0], [monthly]);
  const previousCal = useMemo(() => {
    const idx = calendarMonthly.findIndex((m) => m.isCurrent);
    return idx >= 0 ? calendarMonthly[idx + 1] ?? null : calendarMonthly[1] ?? null;
  }, [calendarMonthly]);

  const [pdfPeriod, setPdfPeriod] = useState(current?.periodKey ?? "");
  const selectedPeriod = monthly.find((m) => m.periodKey === pdfPeriod) ?? current;

  const monthlyChart = useMemo(
    () =>
      [...calendarMonthly].reverse().map((r) => ({
        name: r.label.replace(/\s+\d{4}$/, "").trim(),
        leads: r.leads,
        visits: r.siteVisits,
        qualified: r.qualified,
      })),
    [calendarMonthly],
  );

  const weeklyChart = useMemo(
    () =>
      weekly.map((w) => ({
        name: w.label.split("–")[0]?.trim() ?? w.label,
        leads: w.leads,
        visits: w.siteVisits,
        engaged: w.engaged,
      })),
    [weekly],
  );

  return (
    <div className="space-y-6">
      {current ? (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-white">{billingLabel}</h2>
              <p className="text-[12px] text-[#888]">
                Billing cycle · {data.monthlyLimit} credits · resets {data.nextResetLabel}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={pdfPeriod}
                onChange={(e) => setPdfPeriod(e.target.value)}
                className="rounded-xl border border-white/15 bg-[#141414] px-3 py-2 text-[12px] text-white outline-none"
              >
                {monthly.map((m) => (
                  <option key={m.periodKey} value={m.periodKey}>
                    {m.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => downloadMonthlyReportPdf(data, data.businessName, selectedPeriod)}
                className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-[12px] font-medium text-white hover:bg-violet-500"
              >
                <FileDown size={14} />
                Monthly PDF
              </button>
              <button
                type="button"
                onClick={() => downloadWeeklyReportPdf(data, data.businessName)}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-[12px] font-medium text-white hover:bg-white/10"
              >
                <FileDown size={14} />
                Weekly PDF
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard label="Credits used" value={`${current.leads} / ${data.monthlyLimit}`} sub={`${current.creditsRemaining} left`} />
            <MetricCard
              label="Site visits"
              value={current.siteVisits}
              sub={
                previousCal ? (
                  <DeltaBadge current={current.siteVisits} previous={previousCal.siteVisits} />
                ) : (
                  `${current.conversionPct}% conversion`
                )
              }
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

      <section className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#666]">Monthly performance</h2>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyChart} barGap={4} barCategoryGap="20%">
              <CartesianGrid stroke={chartGrid} vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: chartTick }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: chartTick }} axisLine={false} tickLine={false} width={36} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 11, color: "#aaa" }} />
              <Bar dataKey="leads" fill="#8B5CF6" name="Leads" radius={[4, 4, 0, 0]} maxBarSize={28} />
              <Bar dataKey="visits" fill="#34D399" name="Site visits" radius={[4, 4, 0, 0]} maxBarSize={28} />
              <Bar dataKey="qualified" fill="#F59E0B" name="Qualified" radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <DataTable
          headers={["Month", "Leads", "Hot", "Warm", "Qualified", "Visits", "Conv.", "Extra"]}
          rows={calendarMonthly.map((row: MonthlyReportRow) => ({
            key: row.periodKey,
            cells: [
              <>
                {row.label}
                {row.isCurrent ? (
                  <span className="ml-2 rounded-full border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-[9px] text-violet-200">
                    Current
                  </span>
                ) : null}
              </>,
              row.leads,
              row.hot,
              row.warm,
              row.qualified,
              row.siteVisits,
              `${row.conversionPct}%`,
              row.extraBillable > 0 ? <span className="text-amber-400">{row.extraBillable}</span> : "—",
            ],
          }))}
        />
      </section>

      <section className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#666]">Weekly breakdown (last 8 weeks)</h2>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={weeklyChart}>
              <CartesianGrid stroke={chartGrid} vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: chartTick }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: chartTick }} axisLine={false} tickLine={false} width={36} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 11, color: "#aaa" }} />
              <Line type="monotone" dataKey="leads" stroke="#8B5CF6" strokeWidth={2} dot={{ r: 3 }} name="Leads" />
              <Line type="monotone" dataKey="visits" stroke="#34D399" strokeWidth={2} dot={{ r: 3 }} name="Site visits" />
              <Line type="monotone" dataKey="engaged" stroke="#F59E0B" strokeWidth={2} dot={{ r: 3 }} name="Engaged" />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <DataTable
          headers={["Week", "Leads", "Engaged", "Qualified", "Hot", "Warm", "Visits", "Conv."]}
          rows={weekly.map((row) => ({
            key: row.weekKey,
            cells: [
              row.label,
              row.leads,
              row.engaged,
              row.qualified,
              row.hot,
              row.warm,
              row.siteVisits,
              `${row.conversionPct}%`,
            ],
          }))}
        />
      </section>
    </div>
  );
}
