"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import type { DashboardStat } from "@/lib/mock-data";
import { useDashboardTheme } from "@/contexts/DashboardThemeContext";
import { dashLabel, dashStatCard, dashTextWhite, dashTrendText } from "@/lib/dashboard/theme-classes";
import { cn } from "@/lib/utils";

type Props = {
  stat: DashboardStat;
};

function sparkPath(values: number[], w = 120, h = 36): string {
  if (!values.length) return "";
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  return values
    .map((v, i) => {
      const x = (i / Math.max(values.length - 1, 1)) * w;
      const y = h - ((v - min) / span) * (h - 4) - 2;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

export default function StatCard({ stat }: Props) {
  const { isLight } = useDashboardTheme();
  const gradId = useId().replace(/:/g, "");
  const target = stat.value;
  const suffix = stat.suffix ?? "";
  const [displayValue, setDisplayValue] = useState(target);
  const line = stat.sparkline?.length ? sparkPath(stat.sparkline) : "";
  const stroke = stat.sparkColor ?? (stat.trendUp ? "#34d399" : "#f87171");
  const className = dashStatCard(isLight);
  const valueColor = isLight ? (stat.valueColor ?? "#1f1710") : (stat.valueColor ?? "#FFFFFF");

  useEffect(() => {
    if (target <= 0) {
      setDisplayValue(0);
      return;
    }
    setDisplayValue(0);
    const durationMs = 600;
    const totalFrames = Math.max(1, Math.round((durationMs / 1000) * 60));
    let frame = 0;
    const timer = window.setInterval(() => {
      frame += 1;
      const progress = Math.min(frame / totalFrames, 1);
      setDisplayValue(Math.round(target * progress));
      if (progress >= 1) window.clearInterval(timer);
    }, 1000 / 60);
    return () => window.clearInterval(timer);
  }, [target]);

  const body = (
    <>
      <p className={dashLabel(isLight)}>{stat.label}</p>
      <p
        className={cn("mt-2 text-[32px] font-light leading-none sm:text-[42px]", dashTextWhite(isLight))}
        style={{ color: valueColor }}
        suppressHydrationWarning
      >
        {displayValue}
        {suffix}
      </p>
      <svg className="pointer-events-none mt-4 h-9 w-full max-w-[140px]" viewBox="0 0 120 36" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`g-${gradId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.35" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>
        {line ? (
          <>
            <path d={`${line} L 120 36 L 0 36 Z`} fill={`url(#g-${gradId})`} stroke="none" />
            <path d={line} stroke={stroke} strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : (
          <path d="M0 28 L30 22 L60 24 L90 14 L120 18" stroke={isLight ? "#d1d5db" : "#333"} strokeWidth="1" fill="none" />
        )}
      </svg>
      <p className={cn("mt-2 text-[11px] leading-snug", dashTrendText(isLight, stat.trendUp))}>{stat.trend}</p>
    </>
  );

  if (stat.href) {
    return (
      <Link href={stat.href} prefetch className={cn(className, "cursor-pointer")}>
        {body}
      </Link>
    );
  }

  return <div className={className}>{body}</div>;
}
