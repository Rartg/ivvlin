/** Site visit times are always India Standard Time (UTC+5:30, no DST). */

export const SITE_VISIT_TZ = "Asia/Kolkata";
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export type IstDateParts = {
  year: number;
  month: number;
  day: number;
};

export type IstTimeParts = {
  hour12: number;
  minute: number;
  period: "AM" | "PM";
};

function readParts(isoOrDate: Date | string, keys: Intl.DateTimeFormatPartTypes[]) {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: SITE_VISIT_TZ,
    ...(keys.includes("year") ? { year: "numeric" as const } : {}),
    ...(keys.includes("month") ? { month: "2-digit" as const } : {}),
    ...(keys.includes("day") ? { day: "2-digit" as const } : {}),
    ...(keys.includes("hour") ? { hour: "numeric" as const, hour12: true as const } : {}),
    ...(keys.includes("minute") ? { minute: "2-digit" as const } : {}),
  }).formatToParts(d);
}

export function istDateParts(isoOrDate: Date | string): IstDateParts {
  const parts = readParts(isoOrDate, ["year", "month", "day"]);
  const year = Number(parts.find((p) => p.type === "year")?.value ?? 0);
  const month = Number(parts.find((p) => p.type === "month")?.value ?? 0);
  const day = Number(parts.find((p) => p.type === "day")?.value ?? 0);
  return { year, month, day };
}

/** Calendar month in IST as `yyyy-MM` (billing / lead credits). */
export function istMonthKey(isoOrDate: Date | string): string {
  const { year, month } = istDateParts(isoOrDate);
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** Human label for an IST month key, e.g. `2026-06` → `June 2026`. */
export function istMonthLabel(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!m) return monthKey;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const anchor = istWallClockToUtcIso(year, month, 15, 12, 0);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: SITE_VISIT_TZ,
    month: "long",
    year: "numeric",
  }).format(new Date(anchor));
}

/** Inclusive IST calendar months from `from` through `to`, oldest first. */
export function istMonthKeysBetween(from: Date | string, to: Date | string): string[] {
  const startKey = istMonthKey(from);
  const endKey = istMonthKey(to);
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

/** UTC ISO for IST month start (00:00 IST on day 1). */
export function istMonthStartUtcIso(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return istWallClockToUtcIso(y, m, 1, 0, 0);
}

/** UTC ISO for last millisecond of an IST calendar month. */
export function istMonthEndUtcIso(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  const nextM = m === 12 ? 1 : m + 1;
  const nextY = m === 12 ? y + 1 : y;
  const nextStart = new Date(istWallClockToUtcIso(nextY, nextM, 1, 0, 0));
  return new Date(nextStart.getTime() - 1).toISOString();
}

export function istWeekday(isoOrDate: Date | string): number {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  const label = new Intl.DateTimeFormat("en-US", {
    timeZone: SITE_VISIT_TZ,
    weekday: "short",
  }).format(d);
  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return map[label.slice(0, 3)] ?? 0;
}

/** Add calendar days on the IST wall clock (for “tomorrow”, “kal”, etc.). */
export function istAddDays(parts: IstDateParts, days: number): IstDateParts {
  const utcMs = Date.UTC(parts.year, parts.month - 1, parts.day + days, 12, 0, 0);
  return istDateParts(new Date(utcMs).toISOString());
}

export function istTimeParts(isoOrDate: Date | string): IstTimeParts {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: SITE_VISIT_TZ,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(d);
  const hourRaw = parts.find((p) => p.type === "hour")?.value ?? "12";
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const period = (parts.find((p) => p.type === "dayPeriod")?.value?.toUpperCase() === "PM" ? "PM" : "AM") as
    | "AM"
    | "PM";
  const hourNum = Number(hourRaw);
  const hour12 = hourNum > 12 ? hourNum - 12 : hourNum === 0 ? 12 : hourNum;
  return { hour12, minute, period };
}

/** Wall clock in IST → UTC ISO for Supabase storage. */
export function istWallClockToUtcIso(
  year: number,
  month: number,
  day: number,
  hour24: number,
  minute: number,
): string {
  const utcMs = Date.UTC(year, month - 1, day, hour24, minute, 0, 0) - IST_OFFSET_MS;
  return new Date(utcMs).toISOString();
}

function siteVisitIstParts(isoOrDate: Date | string) {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: SITE_VISIT_TZ,
  }).formatToParts(d);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    weekday: pick("weekday"),
    day: pick("day"),
    month: pick("month"),
    hour: pick("hour"),
    minute: pick("minute"),
    period: pick("dayPeriod").toUpperCase(),
  };
}

/** Human-readable slot for dashboard + WhatsApp prompts. */
export function formatSiteVisitIst(isoOrDate: Date | string, withTz = false): string {
  const p = siteVisitIstParts(isoOrDate);
  if (!p) return "";
  const formatted = `${p.weekday}, ${p.day} ${p.month}, ${p.hour}:${p.minute} ${p.period}`;
  return withTz ? `${formatted} IST` : formatted;
}

/** Compact label for dashboard tables: `Tue 23 Jun · 11:00 AM`. */
export function formatSiteVisitDashboard(isoOrDate: Date | string): string {
  const p = siteVisitIstParts(isoOrDate);
  if (!p) return "";
  return `${p.weekday} ${p.day} ${p.month} · ${p.hour}:${p.minute} ${p.period}`;
}

/** Time-only in IST for briefing rows. */
export function formatSiteVisitTimeIst(isoOrDate: Date | string): string {
  const p = siteVisitIstParts(isoOrDate);
  if (!p) return "";
  return `${p.hour}:${p.minute} ${p.period}`;
}
