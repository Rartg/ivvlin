import { istDateParts, istWallClockToUtcIso } from "@/lib/site-visits/ist-time";

export type LeadUsagePeriod = { label: string; startIso: string; includedEndIso: string; overageEndIso: string };

const JULY_TRANSITION_START = "2026-06-21T18:30:00.000Z";
const JULY_INCLUDED_END = "2026-07-22T18:29:59.999Z";
const JULY_OVERAGE_END = "2026-07-30T18:29:59.999Z";

export function resolveLeadUsagePeriod(now = new Date()): LeadUsagePeriod {
  if (now >= new Date(JULY_TRANSITION_START) && now <= new Date(JULY_OVERAGE_END)) {
    return { label: "22 Jun – 30 Jul 2026", startIso: JULY_TRANSITION_START, includedEndIso: JULY_INCLUDED_END, overageEndIso: JULY_OVERAGE_END };
  }
  const { year, month } = istDateParts(now);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const endIso = new Date(new Date(istWallClockToUtcIso(nextYear, nextMonth, 1, 0, 0)).getTime() - 1).toISOString();
  return {
    label: new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(now),
    startIso: istWallClockToUtcIso(year, month, 1, 0, 0), includedEndIso: endIso, overageEndIso: endIso,
  };
}
