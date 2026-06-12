import type { ReactNode } from "react";

type Props = {
  label: string;
  value: ReactNode;
  delta?: {
    text: string;
    kind: "up" | "down" | "neutral";
  };
};

export default function StatCard({ label, value, delta }: Props) {
  const deltaColor =
    delta?.kind === "up"
      ? "text-emerald-400"
      : delta?.kind === "down"
        ? "text-red-400"
        : "text-amber-400";

  return (
    <div className="rounded-xl border border-[#1A1A1A] bg-[#0D0D0D] px-6 py-5">
      <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#555]">{label}</div>
      <div className="mt-3 text-[32px] font-light leading-none text-white">{value}</div>
      {delta ? (
        <div className={`mt-3 text-[12px] font-medium ${deltaColor}`}>{delta.text}</div>
      ) : (
        <div className="mt-3 text-[12px] font-medium text-[#555]">&nbsp;</div>
      )}
    </div>
  );
}
