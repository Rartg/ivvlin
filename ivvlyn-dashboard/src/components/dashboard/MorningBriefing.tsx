"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Bot, Calendar, Moon, PhoneCall, RefreshCw, Sun } from "lucide-react";
import { motion } from "framer-motion";
import { useDashboardTheme } from "@/contexts/DashboardThemeContext";
import { dashFaint, dashPanel, dashRowBorder, dashRowHover, dashTextWhite } from "@/lib/dashboard/theme-classes";
import { cn } from "@/lib/utils";

const iconMap = {
  Moon,
  Calendar,
  RefreshCw,
  PhoneCall,
  Bot,
};

export type BriefingItem = {
  icon: keyof typeof iconMap;
  text: string;
  details: string[];
  href?: string;
};

type Props = {
  items: BriefingItem[];
};

export default function MorningBriefing({ items }: Props) {
  const { isLight } = useDashboardTheme();
  const [selected, setSelected] = useState<BriefingItem | null>(null);
  const [showAll, setShowAll] = useState(false);
  const dateText = new Intl.DateTimeFormat("en-IN", {
    month: "short",
    day: "numeric",
  }).format(new Date());

  const selectedDetails = useMemo(() => {
    if (!selected) return [];
    return selected.details.length ? selected.details : ["No live details available for this item."];
  }, [selected]);

  return (
    <>
      <div className={cn(dashPanel(isLight), "p-4 sm:p-5", isLight ? "bg-white/60" : "bg-[#111111]")}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sun size={16} color="#F59E0B" />
            <p className={cn("text-[13px]", dashTextWhite(isLight))}>Morning Briefing</p>
          </div>
          <p className={cn("text-[11px]", dashFaint(isLight))}>{dateText}</p>
        </div>

        <div className="mt-3">
          {items.map((item) => {
            const Icon = iconMap[item.icon];
            const active = selected?.text === item.text;
            return (
              <button
                key={item.text}
                type="button"
                onClick={() => setSelected(item)}
                className={cn(
                  "flex w-full items-center gap-2 border-b py-2 text-left transition-colors duration-150",
                  dashRowBorder(isLight),
                  dashRowHover(isLight),
                  active && (isLight ? "bg-black/[0.04]" : "bg-[#151515]"),
                )}
              >
                <Icon size={12} color={active ? "#A78BFA" : isLight ? "#9ca3af" : "#555555"} />
                <p className={cn("text-[12px]", active ? (isLight ? "text-[#374151]" : "text-[#ddd]") : dashFaint(isLight))}>
                  {item.text}
                </p>
              </button>
            );
          })}
        </div>

        <motion.button
          type="button"
          onClick={() => setShowAll(true)}
          className={cn("mt-3 text-[11px] transition-colors duration-150", dashFaint(isLight), isLight ? "hover:text-[#0A0A0A]" : "hover:text-white")}
          whileHover={{ opacity: 1 }}
        >
          View detailed briefing →
        </motion.button>
      </div>

      {(selected || showAll) && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-3 pb-safe sm:items-center sm:p-4">
          <div className="max-h-[min(88dvh,640px)] w-full max-w-xl overflow-y-auto rounded-xl border border-[#252525] bg-[#111111] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[14px] font-medium text-white">
                {selected?.text ?? "Detailed Morning Briefing"}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelected(null);
                  setShowAll(false);
                }}
                className="text-[12px] text-[#777] hover:text-white"
              >
                Close
              </button>
            </div>

            <div className="mt-4 space-y-2">
              {showAll && !selected
                ? items.map((item) => (
                    <button
                      key={item.text}
                      type="button"
                      onClick={() => setSelected(item)}
                      className="block w-full rounded-lg border border-[#1E1E1E] bg-[#0D0D0D] px-3 py-2 text-left text-[12px] text-[#BEBEBE] hover:border-[#333]"
                    >
                      {item.text}
                    </button>
                  ))
                : selectedDetails.map((line) => (
                    <p
                      key={line}
                      className="rounded-lg border border-[#1E1E1E] bg-[#0D0D0D] px-3 py-2 text-[12px] text-[#BEBEBE]"
                    >
                      {line}
                    </p>
                  ))}
            </div>

            {selected?.href ? (
              <div className="mt-4 flex justify-end">
                <Link
                  href={selected.href}
                  onClick={() => {
                    setSelected(null);
                    setShowAll(false);
                  }}
                  className="rounded-lg border border-violet-500/40 bg-violet-500/15 px-3 py-1.5 text-[12px] text-violet-200 hover:bg-violet-500/25"
                >
                  Open in dashboard →
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </>
  );
}
