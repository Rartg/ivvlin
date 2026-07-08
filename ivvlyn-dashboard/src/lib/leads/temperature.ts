/** Canonical hot / warm / cold bands — single source of truth for dashboard + scoring. */

export const TEMP_COLD_MAX = 29;
export const TEMP_HOT_MIN = 70;

export type LeadTemperature = "cold" | "warm" | "hot";

export function temperatureFromScore(score: number | null | undefined): LeadTemperature {
  const s = typeof score === "number" && !Number.isNaN(score) ? score : 0;
  if (s >= TEMP_HOT_MIN) return "hot";
  if (s > TEMP_COLD_MAX) return "warm";
  return "cold";
}

export function leadTemperatureScore(lead: { score?: number | null }): number {
  if (typeof lead.score === "number" && !Number.isNaN(lead.score)) return lead.score;
  if (lead.score != null && !Number.isNaN(Number(lead.score))) return Number(lead.score);
  return 0;
}

export function leadIsHotByScore(lead: { score?: number | null }): boolean {
  return temperatureFromScore(leadTemperatureScore(lead)) === "hot";
}

export function leadIsWarmByScore(lead: { score?: number | null }): boolean {
  return temperatureFromScore(leadTemperatureScore(lead)) === "warm";
}

export function leadIsColdByScore(lead: { score?: number | null }): boolean {
  return temperatureFromScore(leadTemperatureScore(lead)) === "cold";
}
