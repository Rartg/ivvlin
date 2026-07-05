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

const card =
  "rounded-2xl border border-white/[0.08] bg-gradient-to-b from-[#161616] via-[#101010] to-[#0a0a0a] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]";

const LEADS_COLOR = "#e5e5e5";
const VISITS_COLOR = "#34d399";
const QUALIFIED_COLOR = "#fbbf24";
const ENGAGED_COLOR = "#60a5fa";

const tooltipStyle = {
  backgroundColor: "#1a1a1a",
  border: "1px solid #333",
  borderRadius: 8,
  fontSize: 12,
  color: "#f5f5f5",
};

function monthShort(label: string) {
  return label.split(" ")[0] ?? label;
}

function MetricCard({ label, value, sub }: { label: string; value: string | number; sub?: React.ReactNode }) {
  return (
    <div className={cn(card, "p-4")}>
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#737373]">{label}</p>
      <p className="mt-2 text-[26px] font-semibold tabular-nums text-[#fafafa]">{value}</p>
      {sub ? <div className="mt-1.5 text-[12px] text-[#a3a3a3]">{sub}</div> : null}
    </div>
  );
}

function DeltaBadge({ current, previous }: { current: number; previous: number }) {
  const delta = previous > 0 ? Math.round(((current - previous) / previous) * 100) : current > 0 ? 100 : 0;
  const up = delta >= 0;
  return (
    <span className={cn("inline-flex items-center gap-1 font-medium", up ? "text-emerald-400" : "text-red-400")}>
      {up ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
      {delta > 0 ? "+" : ""}
      {delta}% vs prior month
    </span>
  );
}

function ReportTable({
  headers,
  rows,
}: {
  headers: string[];
  rows: Array<{ key: string; cells: (string | number | React.ReactNode)[] }>;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-white/[0.06]">
      <table className="w-full min-w-[680px] text-left text-[13px]">
        <thead>
          <tr className="border-b border-white/[0.08] bg-[#0d0d0d] text-[10px] uppercase tracking-[0.12em] text-[#737373]">
            {headers.map((h) => (
              <th key={h} className="px-4 py-3 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="bg-[#111111]">
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-white/[0.05] last:border-0">
              {row.cells.map((cell, i) => (
                <td
                  key={i}
                  className={cn(
                    "px-4 py-3 tabular-nums text-[#d4d4d4]",
                    i === 0 && "font-medium text-[#fafafa]",
                  )}
                >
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
  const billingMonthly = data.monthly ?? [];
  const months = (data.calendarMonthly?.length ? data.calendarMonthly : billingMonthly) as MonthlyReportRow[];
  const weekly = data.weekly ?? [];

  const billing = useMemo(
    () => billingMonthly.find((m) => m.isCurrent) ?? billingMonthly[0] ?? null,
    [billingMonthly],
  );
  const currentCalMonth = useMemo(
    () => months.find((m) => m.isCurrent) ?? months[0] ?? null,
    [months],
  );
  const previousCal = useMemo(() => {
    const idx = months.findIndex((m) => m.isCurrent);
    return idx >= 0 ? months[idx + 1] ?? null : months[1] ?? null;
  }, [months]);

  const billingLabel = data.currentBillingMonthLabel ?? data.currentPeriodLabel ?? "Current period";
  const [pdfMonth, setPdfMonth] = useState(currentCalMonth?.periodKey ?? months[0]?.periodKey ?? "");
  const pdfRow = months.find((m) => m.periodKey === pdfMonth) ?? currentCalMonth;

  const monthlyChart = useMemo(
    () =>
      [...months].reverse().map((r) => ({
        name: monthShort(r.label),
        leads: r.leads,
        visits: r.siteVisits,
        qualified: r.qualified,
      })),
    [months],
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
    <div className="space-y-5">
      {/* Billing summary */}
      {billing ? (
        <section className={cn(card, "p-5")}>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#737373]">Billing period</p>
              <h2 className="mt-1 text-[18px] font-semibold text-[#fafafa]">{billingLabel}</h2>
              <p className="mt-1 text-[13px] text-[#a3a3a3]">
                {data.monthlyLimit} credits · resets {data.nextResetLabel}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={pdfMonth}
                onChange={(e) => setPdfMonth(e.target.value)}
                className="rounded-lg border border-white/15 bg-[#1a1a1a] px-3 py-2 text-[13px] text-[#fafafa] outline-none"
              >
                {months.map((m) => (
                  <option key={m.periodKey} value={m.periodKey}>
                    {m.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => downloadMonthlyReportPdf(data, data.businessName, pdfRow ?? undefined)}
                className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-[#fafafa] px-4 py-2 text-[13px] font-medium text-[#0a0a0a] hover:bg-white"
              >
                <FileDown size={14} />
                Monthly PDF
              </button>
              <button
                type="button"
                onClick={() => downloadWeeklyReportPdf(data, data.businessName)}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#1a1a1a] px-4 py-2 text-[13px] font-medium text-[#fafafa] hover:bg-[#222]"
              >
                <FileDown size={14} />
                Weekly PDF
              </button>
            </div>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label="Credits used"
              value={`${billing.leads} / ${data.monthlyLimit}`}
              sub={`${billing.creditsRemaining} remaining`}
            />
            <MetricCard label="Site visits" value={billing.siteVisits} sub={`${billing.conversionPct}% conversion`} />
            <MetricCard label="Qualified" value={billing.qualified} sub={`${billing.engaged} engaged`} />
            <MetricCard
              label="Hot / Warm"
              value={`${billing.hot} / ${billing.warm}`}
              sub={billing.extraBillable > 0 ? `${billing.extraBillable} extra billable` : "Within plan"}
            />
          </div>
        </section>
      ) : null}

      {/* Calendar months */}
      <section className={cn(card, "space-y-4 p-5")}>
        <div>
          <h2 className="text-[13px] font-semibold text-[#fafafa]">Monthly report</h2>
          <p className="mt-0.5 text-[12px] text-[#737373]">Leads captured per calendar month</p>
        </div>

        <div className="h-52 rounded-xl bg-[#0a0a0a] p-2">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyChart} barGap={6} barCategoryGap="28%">
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#a3a3a3" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#737373" }} axisLine={false} tickLine={false} width={40} />
              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgba(255,255,255,0.04)" }} />
              <Legend wrapperStyle={{ fontSize: 12, color: "#a3a3a3", paddingTop: 8 }} />
              <Bar dataKey="leads" fill={LEADS_COLOR} name="Leads" radius={[3, 3, 0, 0]} maxBarSize={22} />
              <Bar dataKey="qualified" fill={QUALIFIED_COLOR} name="Qualified" radius={[3, 3, 0, 0]} maxBarSize={22} />
              <Bar dataKey="visits" fill={VISITS_COLOR} name="Site visits" radius={[3, 3, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {currentCalMonth && previousCal ? (
          <p className="text-[12px] text-[#a3a3a3]">
            {monthShort(currentCalMonth.label)} vs {monthShort(previousCal.label)}:{" "}
            <DeltaBadge current={currentCalMonth.leads} previous={previousCal.leads} />
          </p>
        ) : null}

        <ReportTable
          headers={["Month", "Leads", "Hot", "Warm", "Qualified", "Visits", "Conv.", "Extra"]}
          rows={months.map((row) => ({
            key: row.periodKey,
            cells: [
              <>
                {row.label}
                {row.isCurrent ? (
                  <span className="ml-2 rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] text-[#d4d4d4]">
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

      {/* Weekly */}
      <section className={cn(card, "space-y-4 p-5")}>
        <div>
          <h2 className="text-[13px] font-semibold text-[#fafafa]">Weekly breakdown</h2>
          <p className="mt-0.5 text-[12px] text-[#737373]">Last 8 weeks</p>
        </div>

        <div className="h-52 rounded-xl bg-[#0a0a0a] p-2">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={weeklyChart}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#a3a3a3" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#737373" }} axisLine={false} tickLine={false} width={40} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12, color: "#a3a3a3", paddingTop: 8 }} />
              <Line type="monotone" dataKey="leads" stroke={LEADS_COLOR} strokeWidth={2} dot={{ r: 3, fill: LEADS_COLOR }} name="Leads" />
              <Line type="monotone" dataKey="visits" stroke={VISITS_COLOR} strokeWidth={2} dot={{ r: 3, fill: VISITS_COLOR }} name="Site visits" />
              <Line type="monotone" dataKey="engaged" stroke={ENGAGED_COLOR} strokeWidth={2} dot={{ r: 3, fill: ENGAGED_COLOR }} name="Engaged" />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <ReportTable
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
