"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isBefore,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  formatSiteVisitIst,
  istDateParts,
  istTimeParts,
  istWallClockToUtcIso,
} from "@/lib/site-visits/ist-time";

type Props = {
  open: boolean;
  /** Epoch ms — stable across parent re-renders (do not pass `new Date()` inline). */
  initialTimestamp?: number | null;
  leadName?: string | null;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (iso: string) => void;
};

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const PERIODS = ["AM", "PM"] as const;

const WHEEL_ITEM_H = 40;
const WHEEL_PAD = 80;

function clampToFuture(d: Date): Date {
  const now = new Date();
  return isBefore(d, now) ? now : d;
}

function indexFromScroll(el: HTMLDivElement): number {
  const center = el.scrollTop + el.clientHeight / 2;
  return Math.round((center - WHEEL_PAD - WHEEL_ITEM_H / 2) / WHEEL_ITEM_H);
}

function scrollToIndex(el: HTMLDivElement, idx: number) {
  el.scrollTop = idx * WHEEL_ITEM_H;
}

function WheelColumn<T extends string | number>({
  items,
  value,
  onChange,
  formatItem,
}: {
  items: readonly T[];
  value: T;
  onChange: (v: T) => void;
  formatItem?: (v: T) => string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const idx = items.indexOf(valueRef.current);
    if (idx >= 0) scrollToIndex(el, idx);
  }, [items]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let scrollEndTimer: ReturnType<typeof setTimeout> | undefined;

    const commitScroll = () => {
      const raw = indexFromScroll(el);
      const idx = Math.max(0, Math.min(items.length - 1, raw));
      scrollToIndex(el, idx);
      const next = items[idx];
      if (next !== valueRef.current) onChangeRef.current(next);
    };

    const onScroll = () => {
      if (scrollEndTimer) clearTimeout(scrollEndTimer);
      scrollEndTimer = setTimeout(commitScroll, 100);
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (scrollEndTimer) clearTimeout(scrollEndTimer);
    };
  }, [items]);

  return (
    <div className="relative h-[200px] flex-1 overflow-hidden">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-10 h-16 bg-gradient-to-b from-[#141416] to-transparent"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-16 bg-gradient-to-t from-[#141416] to-transparent"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute inset-x-0 top-1/2 z-10 h-10 -translate-y-1/2 rounded-lg border border-white/10 bg-white/[0.06]"
        aria-hidden
      />
      <div
        ref={ref}
        className="h-full overflow-y-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{ scrollSnapType: "y mandatory", paddingTop: WHEEL_PAD, paddingBottom: WHEEL_PAD }}
      >
        {items.map((item) => {
          const active = item === value;
          const label = formatItem ? formatItem(item) : String(item).padStart(2, "0");
          return (
            <button
              key={String(item)}
              type="button"
              onClick={() => {
                onChangeRef.current(item);
                const el = ref.current;
                if (el) {
                  const idx = items.indexOf(item);
                  if (idx >= 0) scrollToIndex(el, idx);
                }
              }}
              className={cn(
                "flex w-full snap-center items-center justify-center text-[20px] font-medium tabular-nums transition-colors",
                active ? "text-white" : "text-neutral-600",
              )}
              style={{ height: WHEEL_ITEM_H }}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function seedFromTimestamp(ts: number | null | undefined): Date {
  if (ts != null && !Number.isNaN(ts)) {
    const d = new Date(ts);
    if (!Number.isNaN(d.getTime())) return clampToFuture(d);
  }
  return clampToFuture(new Date());
}

function readTimeParts(d: Date) {
  return istTimeParts(d);
}

export default function VisitReschedulePicker({
  open,
  initialTimestamp,
  leadName,
  busy,
  onClose,
  onConfirm,
}: Props) {
  const [viewMonth, setViewMonth] = useState(() => startOfMonth(new Date()));
  const [selectedDay, setSelectedDay] = useState(() => startOfDay(new Date()));
  const [hour12, setHour12] = useState(11);
  const [minute, setMinute] = useState(0);
  const [period, setPeriod] = useState<"AM" | "PM">("AM");

  // Seed only when the sheet opens — never reset while the user is picking a time.
  useEffect(() => {
    if (!open) return;
    const seed = seedFromTimestamp(initialTimestamp);
    const parts = readTimeParts(seed);
    setViewMonth(startOfMonth(seed));
    setSelectedDay(startOfDay(seed));
    setHour12(parts.hour12);
    setMinute(parts.minute);
    setPeriod(parts.period);
  }, [open, initialTimestamp]);

  const calendarDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(viewMonth));
    const end = endOfWeek(endOfMonth(viewMonth));
    return eachDayOfInterval({ start, end });
  }, [viewMonth]);

  const composedIso = useMemo(() => {
    let h = hour12 % 12;
    if (period === "PM") h += 12;
    const { year, month, day } = istDateParts(selectedDay);
    return istWallClockToUtcIso(year, month, day, h, minute);
  }, [selectedDay, hour12, minute, period]);

  const composedLabel = useMemo(() => formatSiteVisitIst(composedIso), [composedIso]);
  const isPastSelection = isBefore(new Date(composedIso), new Date());
  const today = startOfDay(new Date());

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button
        type="button"
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        aria-label="Close"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal
        aria-labelledby="reschedule-title"
        className="visit-reschedule-modal relative z-10 w-full max-w-[400px] overflow-hidden rounded-t-[28px] border border-white/10 bg-[#1c1c1e] shadow-2xl sm:rounded-[28px]"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="size-5" />
          </button>
          <div className="text-center">
            <p id="reschedule-title" className="text-[15px] font-semibold text-white">
              Reschedule visit
            </p>
            {leadName ? <p className="text-[12px] text-neutral-500">{leadName}</p> : null}
          </div>
          <button
            type="button"
            disabled={busy || isPastSelection}
            onClick={() => onConfirm(composedIso)}
            className="rounded-full px-3 py-1.5 text-[15px] font-semibold text-violet-400 transition-colors hover:text-violet-300 disabled:opacity-40"
          >
            {busy ? "Saving…" : "Done"}
          </button>
        </div>

        <div className="px-5 pt-4 pb-2">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setViewMonth((m) => subMonths(m, 1))}
              className="rounded-full p-2 text-violet-400 hover:bg-white/10"
            >
              <ChevronLeft className="size-5" />
            </button>
            <p className="text-[17px] font-semibold tracking-tight text-white">{format(viewMonth, "MMMM yyyy")}</p>
            <button
              type="button"
              onClick={() => setViewMonth((m) => addMonths(m, 1))}
              className="rounded-full p-2 text-violet-400 hover:bg-white/10"
            >
              <ChevronRight className="size-5" />
            </button>
          </div>

          <div className="mt-3 grid grid-cols-7 gap-y-1">
            {WEEKDAYS.map((d, i) => (
              <div key={`${d}-${i}`} className="py-1 text-center text-[11px] font-medium text-neutral-500">
                {d}
              </div>
            ))}
            {calendarDays.map((day) => {
              const inMonth = isSameMonth(day, viewMonth);
              const selected = isSameDay(day, selectedDay);
              const disabled = isBefore(day, today);
              return (
                <button
                  key={day.toISOString()}
                  type="button"
                  disabled={disabled}
                  onClick={() => setSelectedDay(day)}
                  className={cn(
                    "mx-auto flex size-9 items-center justify-center rounded-full text-[15px] font-medium transition-colors",
                    !inMonth && "text-neutral-700",
                    inMonth && !selected && !disabled && "text-white hover:bg-white/10",
                    inMonth && disabled && "text-neutral-700",
                    selected && "bg-violet-500 text-white shadow-[0_2px_8px_rgba(139,92,246,0.45)]",
                  )}
                >
                  {format(day, "d")}
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-white/[0.08] px-3 py-2">
          <p className="mb-1 text-center text-[11px] font-medium uppercase tracking-[0.14em] text-neutral-500">
            Time
          </p>
          <div className="visit-reschedule-wheel flex items-center gap-0 rounded-2xl bg-[#141416] px-1">
            <WheelColumn items={HOURS} value={hour12} onChange={setHour12} />
            <span className="pb-1 text-[20px] font-semibold text-neutral-500">:</span>
            <WheelColumn
              items={MINUTES}
              value={minute}
              onChange={setMinute}
              formatItem={(m) => String(m).padStart(2, "0")}
            />
            <WheelColumn items={PERIODS} value={period} onChange={setPeriod} />
          </div>
        </div>

        <div className="border-t border-white/[0.06] px-5 py-3 text-center">
          <p className="text-[13px] text-neutral-400">
            New slot:{" "}
            <span className="font-medium text-white">{composedLabel}</span>
          </p>
          <p className="mt-1 text-[11px] text-neutral-600">Times are in IST · Vaani will confirm on WhatsApp</p>
        </div>
      </div>
    </div>
  );
}
