"use client";

import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import type { DashboardStat } from "@/lib/mock-data";

type Props = {
  stat: DashboardStat;
  delay?: number;
};

function useCountUp(target: number, durationMs = 600) {
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (target <= 0) {
      setValue(0);
      return;
    }
    let frame = 0;
    const totalFrames = Math.max(1, Math.round((durationMs / 1000) * 60));
    const timer = setInterval(() => {
      frame += 1;
      const progress = Math.min(frame / totalFrames, 1);
      setValue(Math.round(target * progress));
      if (progress >= 1) clearInterval(timer);
    }, 1000 / 60);
    return () => clearInterval(timer);
  }, [durationMs, target]);

  return value;
}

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

export default function StatCard({ stat, delay = 0 }: Props) {
  const gradId = useId().replace(/:/g, "");
  const count = useCountUp(stat.value);
  const valueText = useMemo(() => `${count}${stat.suffix ?? ""}`, [count, stat.suffix]);
  const line = stat.sparkline?.length ? sparkPath(stat.sparkline) : "";
  const stroke = stat.sparkColor ?? (stat.trendUp ? "#34d399" : "#f87171");

  const inner = (
    <>
      <p className="text-[10px] uppercase tracking-[0.12em] text-[#6b6b6b]">{stat.label}</p>
      <p className="mt-2 text-[42px] font-light leading-none text-white" style={{ color: stat.valueColor ?? "#FFFFFF" }}>
        {valueText}
      </p>
      <svg className="mt-4 h-9 w-full max-w-[140px]" viewBox="0 0 120 36" fill="none" aria-hidden="true">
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
          <path d="M0 28 L30 22 L60 24 L90 14 L120 18" stroke="#333" strokeWidth="1" fill="none" />
        )}
      </svg>
      <p className="mt-2 text-[11px] leading-snug text-[#9a9a9a]" style={{ color: stat.trendUp ? "#6ee7b7" : "#fca5a5" }}>
        {stat.trend}
      </p>
    </>
  );

  const className =
    "block rounded-xl border border-[#252525] bg-gradient-to-b from-[#111] to-[#0c0c0c] p-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] transition-colors duration-150 hover:border-[#333]";

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: "easeOut", delay: Math.min(delay, 0.12) }}
    >
      {stat.href ? (
        <Link href={stat.href} prefetch className={`${className} cursor-pointer`}>
          {inner}
        </Link>
      ) : (
        <div className={className}>{inner}</div>
      )}
    </motion.div>
  );
}
