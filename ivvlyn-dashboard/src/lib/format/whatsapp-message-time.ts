import { differenceInHours, isSameDay, isYesterday, subDays } from "date-fns";

const TZ = "Asia/Kolkata";

function formatClock(d: Date): string {
  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: TZ,
  }).format(d);
}

/** WhatsApp-style message timestamp: time today, date+time when older than 24h. */
export function formatWhatsAppMessageTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";

  const time = formatClock(d);
  const hoursAgo = differenceInHours(now, d);

  if (hoursAgo < 24 && isSameDay(d, now)) {
    return time;
  }

  if (isYesterday(d, now)) {
    return `Yesterday, ${time}`;
  }

  const weekAgo = subDays(now, 6);
  if (d >= weekAgo) {
    const day = new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: TZ }).format(d);
    return `${day}, ${time}`;
  }

  const datePart = new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" as const } : {}),
    timeZone: TZ,
  }).format(d);

  return `${datePart}, ${time}`;
}
