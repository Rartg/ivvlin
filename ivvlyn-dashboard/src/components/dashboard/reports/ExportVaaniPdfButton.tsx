"use client";

import { useState } from "react";
import { FileDown, Loader2 } from "lucide-react";
import type { VaaniMonthlyReportPayload } from "@/lib/reports/vaani-monthly-types";
import { downloadVaaniMonthlyPdf } from "@/lib/reports/download-vaani-monthly-pdf";
import { useDashboardTheme } from "@/contexts/DashboardThemeContext";
import { dashExportBtn, dashSelect } from "@/lib/dashboard/theme-classes";
import { cn } from "@/lib/utils";

type PeriodOption = { key: string; label: string };

type Props = {
  months: PeriodOption[];
  weeks: PeriodOption[];
  defaultMonth: string;
  defaultWeek: string;
  className?: string;
};

export default function ExportVaaniPdfButton({
  months,
  weeks,
  defaultMonth,
  defaultWeek,
  className,
}: Props) {
  const { isLight } = useDashboardTheme();
  const [periodType, setPeriodType] = useState<"monthly" | "weekly">("monthly");
  const [month, setMonth] = useState(defaultMonth);
  const [week, setWeek] = useState(defaultWeek);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const periodOptions = periodType === "monthly" ? months : weeks;
  const periodValue = periodType === "monthly" ? month : week;

  async function onExport() {
    setLoading(true);
    setToast(null);
    try {
      const param = periodType === "monthly" ? `month=${encodeURIComponent(month)}` : `week=${encodeURIComponent(week)}`;
      const endpoint =
        periodType === "monthly"
          ? `/api/dashboard/reports/vaani-monthly?${param}`
          : `/api/dashboard/reports/vaani-weekly?${param}`;
      const res = await fetch(endpoint, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load report data");
      const json = (await res.json()) as { ok: boolean; report?: VaaniMonthlyReportPayload };
      if (!json.ok || !json.report) throw new Error("Invalid report response");
      await downloadVaaniMonthlyPdf(json.report);
      setToast("PDF downloaded successfully");
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Export failed");
    } finally {
      setLoading(false);
      setTimeout(() => setToast(null), 4000);
    }
  }

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <div
        className={cn(
          "inline-flex rounded-lg border p-0.5",
          isLight ? "border-[rgba(120,83,45,0.14)] bg-[rgba(255,250,241,0.65)]" : "border-white/15 bg-[#1a1a1a]",
        )}
      >
        {(["monthly", "weekly"] as const).map((t) => (
          <button
            key={t}
            type="button"
            disabled={loading}
            onClick={() => setPeriodType(t)}
            className={cn(
              "rounded-md px-3 py-1.5 text-[12px] font-medium capitalize transition-colors disabled:opacity-50",
              periodType === t
                ? isLight
                  ? "dash-premium-button text-[#1f1710]"
                  : "bg-[#fafafa] text-[#0a0a0a]"
                : isLight
                  ? "text-[#8a745e] hover:text-[#1f1710]"
                  : "text-[#a3a3a3] hover:text-white",
            )}
          >
            {t}
          </button>
        ))}
      </div>
      <select
        value={periodValue}
        onChange={(e) => {
          if (periodType === "monthly") setMonth(e.target.value);
          else setWeek(e.target.value);
        }}
        disabled={loading}
        className={cn(dashSelect(isLight), "disabled:opacity-50")}
      >
        {periodOptions.map((m) => (
          <option key={m.key} value={m.key}>
            {m.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => void onExport()}
        disabled={loading}
        className={cn(dashExportBtn(isLight), "disabled:opacity-60")}
      >
        {loading ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />}
        {loading ? "Generating…" : "Export PDF Report"}
      </button>
      {toast ? (
        <span
          className={cn(
            "text-[12px]",
            toast.includes("success") ? (isLight ? "text-emerald-600" : "text-emerald-400") : isLight ? "text-red-600" : "text-red-400",
          )}
        >
          {toast}
        </span>
      ) : null}
    </div>
  );
}
