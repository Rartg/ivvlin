import { differenceInHours } from "date-fns";
import { istDateParts } from "@/lib/site-visits/ist-time";

const TZ = "Asia/Kolkata";

function formatClock(d: Date): string {
  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: TZ,
  }).format(d);
}

function istDayKey(d: Date): string {
  const { year, month, day } = istDateParts(d);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function shiftIstDayKey(key: string, deltaDays: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return istDayKey(new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0)));
}

/** WhatsApp-style message timestamp: time today, date+time when older than 24h. */
export function formatWhatsAppMessageTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";

  const time = formatClock(d);
  const hoursAgo = differenceInHours(now, d);
  const dKey = istDayKey(d);
  const nowKey = istDayKey(now);

  if (hoursAgo < 24 && dKey === nowKey) {
    return time;
  }

  if (dKey === shiftIstDayKey(nowKey, -1)) {
    return `Yesterday, ${time}`;
  }

  const weekStartKey = shiftIstDayKey(nowKey, -6);
  if (dKey >= weekStartKey) {
    const day = new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: TZ }).format(d);
    return `${day}, ${time}`;
  }

  const dParts = istDateParts(d);
  const nowParts = istDateParts(now);
  const datePart = new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    ...(dParts.year !== nowParts.year ? { year: "numeric" as const } : {}),
    timeZone: TZ,
  }).format(d);

  return `${datePart}, ${time}`;
}
