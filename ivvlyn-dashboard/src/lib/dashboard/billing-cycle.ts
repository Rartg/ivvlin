import { format } from "date-fns";
import { istAddDays, istDateParts, istWallClockToUtcIso } from "@/lib/site-visits/ist-time";

/** Billing anchor day from `clients.billing_cycle_start` (default 1 = calendar month). */
export function billingAnchorDay(billingCycleStart: string | null | undefined): number {
  if (!billingCycleStart) return 1;
  const { day } = istDateParts(billingCycleStart);
  return day >= 1 && day <= 28 ? day : 1;
}

/**
 * Period key = `yyyy-MM` of the IST month when the billing period starts.
 * e.g. anchor 23 → period `2026-06` = 23 Jun – 22 Jul 2026.
 */
export function billingPeriodKey(isoOrDate: Date | string, anchorDay = 1): string {
  const { year, month, day } = istDateParts(isoOrDate);
  if (anchorDay <= 1) {
    return `${year}-${String(month).padStart(2, "0")}`;
  }
  if (day >= anchorDay) {
    return `${year}-${String(month).padStart(2, "0")}`;
  }
  const prevM = month === 1 ? 12 : month - 1;
  const prevY = month === 1 ? year - 1 : year;
  return `${prevY}-${String(prevM).padStart(2, "0")}`;
}

export function billingPeriodStartUtcIso(periodKey: string, anchorDay = 1): string {
  const [y, m] = periodKey.split("-").map(Number);
  const day = anchorDay <= 1 ? 1 : anchorDay;
  return istWallClockToUtcIso(y, m, day, 0, 0);
}

export function billingPeriodEndUtcIso(periodKey: string, anchorDay = 1): string {
  const [y, m] = periodKey.split("-").map(Number);
  if (anchorDay <= 1) {
    const nextM = m === 12 ? 1 : m + 1;
    const nextY = m === 12 ? y + 1 : y;
    return new Date(new Date(istWallClockToUtcIso(nextY, nextM, 1, 0, 0)).getTime() - 1).toISOString();
  }
  const nextM = m === 12 ? 1 : m + 1;
  const nextY = m === 12 ? y + 1 : y;
  return new Date(new Date(istWallClockToUtcIso(nextY, nextM, anchorDay, 0, 0)).getTime() - 1).toISOString();
}

export function billingPeriodLabel(periodKey: string, anchorDay = 1): string {
  const start = new Date(billingPeriodStartUtcIso(periodKey, anchorDay));
  const end = new Date(billingPeriodEndUtcIso(periodKey, anchorDay));
  if (anchorDay <= 1) {
    return format(start, "MMMM yyyy");
  }
  return `${format(start, "d MMM")} – ${format(end, "d MMM yyyy")}`;
}

/** Friendly billing label: "June – July 2026" for 23rd-anchored cycles. */
export function billingPeriodMonthLabel(periodKey: string, anchorDay = 1): string {
  const start = new Date(billingPeriodStartUtcIso(periodKey, anchorDay));
  const end = new Date(billingPeriodEndUtcIso(periodKey, anchorDay));
  const startMonth = format(start, "MMMM");
  const endMonth = format(end, "MMMM");
  const year = format(end, "yyyy");
  if (anchorDay <= 1) return `${startMonth} ${year}`;
  if (startMonth === endMonth) return `${startMonth} ${year}`;
  return `${startMonth} – ${endMonth} ${year}`;
}

export function billingPeriodKeysBetween(from: Date | string, to: Date | string, anchorDay = 1): string[] {
  const startKey = billingPeriodKey(from, anchorDay);
  const endKey = billingPeriodKey(to, anchorDay);
  const keys: string[] = [];
  let [y, m] = startKey.split("-").map(Number);
  const [ey, em] = endKey.split("-").map(Number);
  while (y < ey || (y === ey && m <= em)) {
    keys.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return keys;
}

export function nextBillingResetLabel(anchorDay: number, now = new Date()): string {
  const { year, month, day } = istDateParts(now);
  if (anchorDay <= 1) {
    const nextM = month === 12 ? 1 : month + 1;
    const nextY = month === 12 ? year + 1 : year;
    return format(new Date(istWallClockToUtcIso(nextY, nextM, 1, 0, 0)), "d MMM yyyy");
  }
  if (day < anchorDay) {
    return format(new Date(istWallClockToUtcIso(year, month, anchorDay, 0, 0)), "d MMM yyyy");
  }
  const nextM = month === 12 ? 1 : month + 1;
  const nextY = month === 12 ? year + 1 : year;
  return format(new Date(istWallClockToUtcIso(nextY, nextM, anchorDay, 0, 0)), "d MMM yyyy");
}

export type IstWeekBucket = {
  weekKey: string;
  label: string;
  startIso: string;
  endIso: string;
};

/** Rolling 7-day IST weeks, oldest first. */
export function istWeekBuckets(weekCount: number, now = new Date()): IstWeekBucket[] {
  const today = istDateParts(now);
  const buckets: IstWeekBucket[] = [];
  for (let i = weekCount - 1; i >= 0; i--) {
    const end = istAddDays(today, -i * 7);
    const start = istAddDays(end, -6);
    const startIso = istWallClockToUtcIso(start.year, start.month, start.day, 0, 0);
    const endIso = istWallClockToUtcIso(end.year, end.month, end.day, 23, 59);
    const weekKey = `${start.year}-${String(start.month).padStart(2, "0")}-${String(start.day).padStart(2, "0")}`;
    const label = `${format(new Date(startIso), "d MMM")} – ${format(new Date(endIso), "d MMM")}`;
    buckets.push({ weekKey, label, startIso, endIso });
  }
  return buckets;
}

export function isoInRange(iso: string, startIso: string, endIso: string): boolean {
  const t = new Date(iso).getTime();
  return t >= new Date(startIso).getTime() && t <= new Date(endIso).getTime();
}
