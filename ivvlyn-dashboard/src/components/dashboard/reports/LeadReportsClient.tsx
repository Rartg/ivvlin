"use client";

import { useMemo } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import ExportVaaniPdfButton from "@/components/dashboard/reports/ExportVaaniPdfButton";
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
import { useDashboardTheme } from "@/contexts/DashboardThemeContext";
import type { LeadReportsData, MonthlyReportRow } from "@/lib/dashboard/lead-reports";
import {
  dashCard,
  dashChartBg,
  dashMuted,
  dashSubtext,
  dashTableBody,
  dashTableCell,
  dashTableCellFirst,
  dashTableHead,
  dashTableRow,
  dashText,
} from "@/lib/dashboard/theme-classes";
import { cn } from "@/lib/utils";

type Props = { data: LeadReportsData };

const LEADS_COLOR = "#e5e5e5";
const VISITS_COLOR = "#34d399";
const QUALIFIED_COLOR = "#fbbf24";
const ENGAGED_COLOR = "#60a5fa";

function monthShort(label: string) {
  return label.split(" ")[0] ?? label;
}

export default function LeadReportsClient({ data }: Props) {
  const { isLight } = useDashboardTheme();
  const card = dashCard(isLight);

  const tooltipStyle = isLight
    ? { backgroundColor: "#fff", border: "1px solid #e5e7eb", borderRadius: 8, fontSize: 12, color: "#111" }
    : { backgroundColor: "#1a1a1a", border: "1px solid #333", borderRadius: 8, fontSize: 12, color: "#f5f5f5" };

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
  const pdfMonths = useMemo(() => months.map((m) => ({ key: m.periodKey, label: m.label })), [months]);
  const pdfWeeks = useMemo(() => weekly.map((w) => ({ key: w.weekKey, label: w.label })), [weekly]);
  const defaultPdfMonth = currentCalMonth?.periodKey ?? months[0]?.periodKey ?? "";
  const defaultPdfWeek = weekly[weekly.length - 1]?.weekKey ?? "";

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

  function MetricCard({ label, value, sub }: { label: string; value: string | number; sub?: React.ReactNode }) {
    return (
      <div className={cn(card, "p-4")}>
        <p className={cn("text-[10px] font-semibold uppercase tracking-[0.14em]", dashMuted(isLight))}>{label}</p>
        <p className={cn("mt-2 text-[26px] font-semibold tabular-nums", dashText(isLight))}>{value}</p>
        {sub ? <div className={cn("mt-1.5 text-[12px]", dashSubtext(isLight))}>{sub}</div> : null}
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
      <div
        className={cn(
          "overflow-x-auto rounded-xl border",
          isLight ? "border-black/[0.06]" : "border-white/[0.06]",
        )}
      >
        <table className="w-full min-w-[680px] text-left text-[13px]">
          <thead>
            <tr className={dashTableHead(isLight)}>
              {headers.map((h) => (
                <th key={h} className="px-4 py-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={dashTableBody(isLight)}>
            {rows.map((row) => (
              <tr key={row.key} className={dashTableRow(isLight)}>
                {row.cells.map((cell, i) => (
                  <td key={i} className={cn(dashTableCell(isLight), i === 0 && dashTableCellFirst(isLight))}>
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

  const gridStroke = isLight ? "rgba(80,55,35,0.1)" : "rgba(255,255,255,0.06)";
  const tickMuted = isLight ? "#8a745e" : "#a3a3a3";
  const tickSubtle = isLight ? "#b8a48f" : "#737373";
  const leadsColor = isLight ? "#1f1710" : LEADS_COLOR;

  return (
    <div className="space-y-5">
      {billing ? (
        <section className={cn(card, "p-5")}>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <p className={cn("text-[10px] font-semibold uppercase tracking-[0.16em]", dashMuted(isLight))}>
                Billing period
              </p>
              <h2 className={cn("mt-1 text-[18px] font-semibold", dashText(isLight))}>{billingLabel}</h2>
              <p className={cn("mt-1 text-[13px]", dashSubtext(isLight))}>
                {data.monthlyLimit} credits · resets {data.nextResetLabel}
              </p>
            </div>
            <ExportVaaniPdfButton
              months={pdfMonths}
              weeks={pdfWeeks}
              defaultMonth={defaultPdfMonth}
              defaultWeek={defaultPdfWeek}
            />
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

      <section className={cn(card, "space-y-4 p-5")}>
        <div>
          <h2 className={cn("text-[13px] font-semibold", dashText(isLight))}>Monthly report</h2>
          <p className={cn("mt-0.5 text-[12px]", dashMuted(isLight))}>Leads captured per calendar month</p>
        </div>

        <div className={cn(dashChartBg(isLight), "h-52")}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyChart} barGap={6} barCategoryGap="28%">
              <CartesianGrid stroke={gridStroke} vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: tickMuted }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: tickSubtle }} axisLine={false} tickLine={false} width={40} />
              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: isLight ? "rgba(0,0,0,0.04)" : "rgba(255,255,255,0.04)" }} />
              <Legend wrapperStyle={{ fontSize: 12, color: tickMuted, paddingTop: 8 }} />
              <Bar dataKey="leads" fill={leadsColor} name="Leads" radius={[3, 3, 0, 0]} maxBarSize={22} />
              <Bar dataKey="qualified" fill={QUALIFIED_COLOR} name="Qualified" radius={[3, 3, 0, 0]} maxBarSize={22} />
              <Bar dataKey="visits" fill={VISITS_COLOR} name="Site visits" radius={[3, 3, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {currentCalMonth && previousCal ? (
          <p className={cn("text-[12px]", dashSubtext(isLight))}>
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
                  <span
                    className={cn(
                      "ml-2 rounded-full border px-2 py-0.5 text-[10px]",
                      isLight
                        ? "border-black/10 bg-black/5 text-[#374151]"
                        : "border-white/15 bg-white/10 text-[#d4d4d4]",
                    )}
                  >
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

      <section className={cn(card, "space-y-4 p-5")}>
        <div>
          <h2 className={cn("text-[13px] font-semibold", dashText(isLight))}>Weekly breakdown</h2>
          <p className={cn("mt-0.5 text-[12px]", dashMuted(isLight))}>Last 8 weeks</p>
        </div>

        <div className={cn(dashChartBg(isLight), "h-52")}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={weeklyChart}>
              <CartesianGrid stroke={gridStroke} vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: tickMuted }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: tickSubtle }} axisLine={false} tickLine={false} width={40} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12, color: tickMuted, paddingTop: 8 }} />
              <Line type="monotone" dataKey="leads" stroke={leadsColor} strokeWidth={2} dot={{ r: 3, fill: leadsColor }} name="Leads" />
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
