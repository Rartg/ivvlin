"use client";

import { motion } from "framer-motion";
import MorningBriefing from "@/components/dashboard/MorningBriefing";
import { useDashboardTheme } from "@/contexts/DashboardThemeContext";
import { dashFaint, dashPanel, dashPill, dashTextWhite } from "@/lib/dashboard/theme-classes";
import { cn } from "@/lib/utils";

type BriefingItem = {
  icon: "Moon" | "Calendar" | "RefreshCw" | "PhoneCall" | "Bot";
  text: string;
  details: string[];
  href?: string;
};

type Props = {
  briefingItems: BriefingItem[];
  delay?: number;
};

const heroPills = ["< 60s · Response Time", "14 days · Follow-up", "24/7 · Always On", "0 · Leads Missed"];

export default function VaaniHeroCard({ briefingItems, delay = 0 }: Props) {
  const { isLight } = useDashboardTheme();

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: "easeOut", delay }}
      className={cn(dashPanel(isLight), "p-4 sm:p-6 lg:p-8")}
    >
      <div className="grid gap-6 sm:gap-8 lg:grid-cols-[3fr_2fr]">
        <div>
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5 items-center justify-center">
              <span className="h-2 w-2 rounded-full bg-[#6C5CE7]" />
              <motion.span
                className="absolute h-2 w-2 rounded-full border border-[#6C5CE7]"
                animate={{ scale: [1, 1.4, 1], opacity: [1, 0, 1] }}
                transition={{ duration: 2.5, repeat: Infinity, ease: "easeOut" }}
              />
            </span>
            <p className={cn("text-[10px] uppercase tracking-[0.12em]", dashFaint(isLight))}>AI EMPLOYEE — LIVE</p>
          </div>

          <h2 className={cn("mt-3 text-[24px] font-light leading-tight sm:mt-4 sm:text-[28px] lg:text-[32px]", dashTextWhite(isLight))}>
            Your AI employee is live.
          </h2>
          <p className={cn("mt-2 text-[13px] sm:text-[14px]", dashFaint(isLight))}>
            Capturing, nurturing and converting leads 24x7 — while you sleep.
          </p>

          <div className="mt-5 flex items-center gap-3 sm:mt-6 sm:gap-4">
            <div
              className={cn(
                "relative flex h-20 w-20 shrink-0 items-center justify-center rounded-full border sm:h-28 sm:w-28",
                isLight ? "border-black/[0.08] bg-white/80" : "border-[#1A1A1A] bg-[#0B0B0B]",
              )}
            >
              <div
                className={cn(
                  "relative flex h-14 w-14 items-center justify-center overflow-hidden rounded-full border sm:h-20 sm:w-20",
                  isLight
                    ? "border-violet-200 bg-[radial-gradient(circle_at_35%_30%,#e9e5ff_0%,#f5f3ff_52%,#ede9fe_100%)] shadow-[0_8px_20px_rgba(108,92,231,0.15),inset_0_1px_0_rgba(255,255,255,0.9)]"
                    : "border-[#232323] bg-[radial-gradient(circle_at_35%_30%,#545454_0%,#252525_52%,#151515_100%)] shadow-[0_8px_20px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.16)]",
                )}
              >
                <div className="absolute -top-1 h-5 w-10 rounded-full bg-[radial-gradient(circle,#8B7EFF_0%,rgba(139,126,255,0)_70%)] opacity-55 blur-[2px]" />
                <span className={cn("text-[11px] font-medium tracking-[0.1em]", isLight ? "text-violet-700" : "text-[#ECE9FF]")}>
                  VAANI
                </span>
              </div>
            </div>
            <div>
              <p className={cn("text-[18px] font-semibold", dashTextWhite(isLight))}>Vaani</p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-2">
            {heroPills.map((pill) => (
              <div key={pill} className={dashPill(isLight)}>
                {pill}
              </div>
            ))}
          </div>
        </div>

        <MorningBriefing items={briefingItems} />
      </div>
    </motion.section>
  );
}
