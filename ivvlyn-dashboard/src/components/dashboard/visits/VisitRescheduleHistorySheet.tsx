"use client";

import { format } from "date-fns";
import { X } from "lucide-react";
import type { RescheduleHistoryEntry } from "@/lib/site-visits/reschedule-history";

type Props = {
  open: boolean;
  leadName?: string | null;
  currentScheduledAt?: string | null;
  rescheduleCount?: number | null;
  history: RescheduleHistoryEntry[];
  onClose: () => void;
};

function fmt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return format(d, "EEE, d MMM yyyy · h:mm a");
}

function sourceLabel(source?: string | null): string {
  const s = String(source ?? "dashboard").toLowerCase();
  if (s === "vaani" || s === "vaani_ai") return "Vaani";
  if (s === "salesperson") return "Sales team";
  return "Dashboard";
}

export default function VisitRescheduleHistorySheet({
  open,
  leadName,
  currentScheduledAt,
  rescheduleCount,
  history,
  onClose,
}: Props) {
  if (!open) return null;

  const ordered = [...history].sort(
    (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime(),
  );

  const totalCount = Math.max(rescheduleCount ?? 0, ordered.length);
  const legacyCount = Math.max(0, totalCount - ordered.length);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button type="button" className="absolute inset-0 bg-black/60 backdrop-blur-sm" aria-label="Close" onClick={onClose} />
      <div
        role="dialog"
        aria-modal
        className="visit-history-modal relative z-10 w-full max-w-md overflow-hidden rounded-t-[24px] border border-white/10 bg-[#1c1c1e] shadow-2xl sm:rounded-[24px]"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <p className="text-[15px] font-semibold text-white">Reschedule history</p>
            {leadName ? <p className="text-[12px] text-neutral-500">{leadName}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white"
          >
            <X className="size-5" />
          </button>
        </div>

        {currentScheduledAt ? (
          <div className="border-b border-white/[0.06] px-5 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-500">Current slot</p>
            <p className="mt-1 text-[14px] font-medium text-white">{fmt(currentScheduledAt)}</p>
          </div>
        ) : null}

        <ul className="max-h-[min(420px,60vh)] divide-y divide-white/[0.06] overflow-y-auto px-5 py-2">
          {legacyCount > 0 ? (
            <li className="py-3 text-[12px] text-neutral-500">
              {legacyCount} earlier reschedule{legacyCount === 1 ? "" : "s"} before detailed tracking was enabled.
            </li>
          ) : null}
          {ordered.length === 0 && legacyCount === 0 ? (
            <li className="py-8 text-center text-[13px] text-neutral-500">
              No reschedules recorded yet.
            </li>
          ) : (
            ordered.map((entry, i) => (
              <li key={`${entry.at}-${i}`} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-[12px] font-medium text-neutral-300">{fmt(entry.at)}</p>
                  <span className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-neutral-400">
                    {sourceLabel(entry.source)}
                  </span>
                </div>
                <div className="mt-2 space-y-1 text-[12px]">
                  <p className="text-neutral-500">
                    <span className="text-neutral-600">From </span>
                    <span className="text-neutral-300">{fmt(entry.from)}</span>
                  </p>
                  <p className="text-neutral-500">
                    <span className="text-neutral-600">To </span>
                    <span className="text-sky-200">{fmt(entry.to)}</span>
                  </p>
                </div>
              </li>
            ))
          )}
        </ul>

        <div className="border-t border-white/[0.06] px-5 py-3 text-center text-[11px] text-neutral-600">
          {totalCount} reschedule{totalCount === 1 ? "" : "s"} total
          {ordered.length > 0 ? ` · ${ordered.length} with full details` : ""}
        </div>
      </div>
    </div>
  );
}
