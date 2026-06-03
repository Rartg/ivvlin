import type { Lead } from "@/lib/types";

type Props = {
  score: number;
};

function scoreColor(score: number) {
  if (score >= 90) return { color: "#4ADE80", bg: "#0F3A22" };
  if (score >= 70) return { color: "#16A34A", bg: "#10311f" };
  if (score >= 50) return { color: "#D97706", bg: "#2A1F0A" };
  return { color: "#888888", bg: "#2A2A2A" };
}

export default function ScoreBar({ score }: Props) {
  const c = scoreColor(score);
  const width = Math.max(0, Math.min(100, score));

  return (
    <div className="flex items-center gap-3">
      <div className="h-1.5 w-24 overflow-hidden rounded-full border border-white/10 bg-white/5">
        <div className="h-full rounded-full" style={{ width: `${width}%`, background: c.color }} />
      </div>
      <div className="text-[12px] font-medium tabular-nums" style={{ color: c.color }}>
        {score}
      </div>
    </div>
  );
}

