"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { useDashboardTheme } from "@/contexts/DashboardThemeContext";
import { cn } from "@/lib/utils";

type Props = {
  used: number;
  limit: number;
  extraThisMonth?: number;
  usagePercent?: number;
  usageAlert?: "none" | "50" | "80" | "100";
  href?: string;
};

const alertText: Record<"none" | "50" | "80" | "100", string> = {
  none: "",
  "50": "Usage alert: 50% of monthly lead quota reached.",
  "80": "Usage alert: 80% reached. Plan top-up may be needed soon.",
  "100": "Usage alert: 100% reached. Extra leads are now billable.",
};

export default function CreditUsageBar({
  used,
  limit,
  extraThisMonth = 0,
  usagePercent,
  usageAlert = "none",
  href = "/dashboard/lead-credits",
}: Props) {
  const { isLight } = useDashboardTheme();
  const ratio = limit > 0 ? used / limit : 0;
  const progress = Math.min(ratio, 1) * 100;
  const remaining = Math.max(limit - used, 0);
  const overLimit = ratio > 1;
  const warning = ratio >= 0.8 && ratio <= 1;
  const pct =
    usagePercent ??
    (limit > 0 && used > 0 && used / limit < 0.01
      ? Math.round((used / limit) * 1000) / 10
      : Math.round(ratio * 100));
  const pctLabel = pct % 1 === 0 ? String(pct) : pct.toFixed(1);

  const fillColor = overLimit ? "#EF4444" : warning ? "#F59E0B" : "#6C5CE7";

  return (
    <Link
      href={href}
      className={cn(
        "block rounded-xl border p-4 transition-colors",
        isLight
          ? "dash-glass-card border-[rgba(120,83,45,0.14)] bg-[rgba(255,250,241,0.72)] hover:border-[rgba(184,135,70,0.28)] hover:bg-[rgba(255,255,255,0.88)]"
          : "border-[#1A1A1A] bg-[#0D0D0D] hover:border-[#333] hover:bg-[#111]",
      )}
      title="View lead credits history"
    >
      <p className={cn("text-[10px] uppercase tracking-[0.12em]", isLight ? "text-[#6b7280]" : "text-[#9ca3af]")}>
        Lead Credits
      </p>
      <p className={cn("mt-2 text-[13px]", isLight ? "text-[#0A0A0A]" : "text-white")}>
        {used} / {limit} leads
      </p>
      <p className={cn("mt-1 text-[10px]", isLight ? "text-[#6b7280]" : "text-[#c4c9d4]")}>
        {pctLabel}% of monthly subscription used
      </p>
      <div className={cn("mt-2 h-1 w-full overflow-hidden rounded-[2px]", isLight ? "bg-black/[0.06]" : "bg-[#1A1A1A]")}>
        <motion.div
          className="h-full rounded-[2px]"
          style={{ backgroundColor: fillColor }}
          initial={{ width: 0 }}
          animate={{ width: `${progress}%` }}
          transition={{ duration: 0.8, ease: "easeOut" }}
        />
      </div>
      <p className={cn("mt-2 text-[10px]", isLight ? "text-[#6b7280]" : "text-[#c4c9d4]")}>
        {overLimit ? "Overage billing active" : `${remaining} remaining`}
      </p>
      <p className={cn("mt-1 text-[10px]", isLight ? "text-[#6b7280]" : "text-[#c4c9d4]")}>
        Extra leads this month: {extraThisMonth}
      </p>
      {usageAlert !== "none" ? (
        <p className={`mt-2 text-[10px] ${usageAlert === "100" ? "text-[#f87171]" : "text-[#fbbf24]"}`}>
          {alertText[usageAlert]}
        </p>
      ) : null}
    </Link>
  );
}
