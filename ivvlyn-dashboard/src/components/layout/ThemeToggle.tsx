"use client";

import { Moon, Sun } from "lucide-react";
import { useDashboardTheme } from "@/contexts/DashboardThemeContext";
import { cn } from "@/lib/utils";

export default function ThemeToggle({ className }: { className?: string }) {
  const { isLight, toggleTheme } = useDashboardTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isLight ? "Switch to dark mode" : "Switch to light mode"}
      className={cn(
        "inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors lg:h-10 lg:w-10",
        isLight
          ? "border-[rgba(120,83,45,0.18)] bg-[rgba(255,250,241,0.72)] text-[#1f1710] shadow-[0_4px_16px_rgba(80,55,35,0.08),inset_0_1px_0_rgba(255,255,255,0.78)] hover:border-[rgba(184,135,70,0.35)] hover:bg-[rgba(255,255,255,0.9)]"
          : "border-white/[0.08] bg-white/[0.04] text-[#a3a3a3] hover:border-violet-500/30 hover:bg-violet-500/10 hover:text-white",
        className,
      )}
    >
      {isLight ? <Moon className="size-[17px]" /> : <Sun className="size-[17px]" />}
    </button>
  );
}
