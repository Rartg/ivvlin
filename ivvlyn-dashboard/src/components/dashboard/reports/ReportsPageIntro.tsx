"use client";

import { useDashboardTheme } from "@/contexts/DashboardThemeContext";
import { dashMuted, dashSubtext, dashText } from "@/lib/dashboard/theme-classes";
import { cn } from "@/lib/utils";

type Props = {
  billingLabel: string;
  monthlyLimit: number;
  nextResetLabel: string;
};

export default function ReportsPageIntro({ billingLabel, monthlyLimit, nextResetLabel }: Props) {
  const { isLight } = useDashboardTheme();

  return (
    <div>
      <p className={cn("text-[10px] font-semibold uppercase tracking-[0.2em]", dashMuted(isLight))}>Performance</p>
      <h1 className={cn("mt-2 text-[22px] font-semibold tracking-tight sm:text-[24px]", dashText(isLight))}>
        Lead reports
      </h1>
      <p className={cn("mt-2 text-[13px]", dashSubtext(isLight))}>
        {billingLabel} · {monthlyLimit} credits/month · resets {nextResetLabel}
      </p>
    </div>
  );
}
