/** Map workflow / computed stage labels to values allowed by `leads_stage_check`. */

import { temperatureFromScore } from "@/lib/leads/temperature";
const DB_STAGES = new Set([
  "new",
  "contacted",
  "qualified",
  "follow_up",
  "interested",
  "site_visit_booked",
  "site_visit_completed",
  "site_visit_no_show",
  "negotiation",
  "won",
  "lost",
  "dnd",
]);

const STAGE_ALIASES: Record<string, string> = {
  intro_sent: "contacted",
  configuration_sent: "qualified",
  budget_received: "interested",
  visit_push: "follow_up",
  visit_day_collected: "follow_up",
  visit_time_collected: "follow_up",
  visit_scheduled: "site_visit_booked",
  visited: "site_visit_completed",
  negotiating: "negotiation",
  closed_won: "won",
  closed_lost: "lost",
  blocked: "dnd",
};

export function normalizeDbStage(stage: string | null | undefined): string {
  const s = String(stage ?? "new").toLowerCase();
  if (DB_STAGES.has(s)) return s;
  if (STAGE_ALIASES[s]) return STAGE_ALIASES[s];
  if (s.includes("site_visit") && s.includes("book")) return "site_visit_booked";
  if (s.includes("visit")) return "follow_up";
  return "contacted";
}

/** Map computed status to values allowed by `leads_status_check`. */
export function normalizeDbStatus(status: string, score: number): string {
  const s = status.toLowerCase();
  if (s === "blocked") return "dnd";
  if (s === "dnd" || s === "lost") return s;
  return temperatureFromScore(score);
}
