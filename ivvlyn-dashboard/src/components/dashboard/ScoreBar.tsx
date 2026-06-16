import type { Lead } from "@/lib/types";

type Props = {
  score: number;
};

import { temperatureFromScore } from "@/lib/leads/temperature";

function scoreColor(score: number) {
  const t = temperatureFromScore(score);
  if (t === "hot") return { color: "#FF6B35", bg: "#3a1a0f" };
  if (t === "warm") return { color: "#F59E0B", bg: "#2A1F0A" };
  return { color: "#60A5FA", bg: "#1e293b" };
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

