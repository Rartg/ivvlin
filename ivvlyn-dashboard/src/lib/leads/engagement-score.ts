/** Live engagement score — mirrors n8n Rule-Based Scoring Engine when DB score is stale (often stuck at 25). */

export type EngagementScoreInput = {
  score?: number | null;
  status?: string | null;
  stage?: string | null;
  budget?: string | null;
  bhk_preference?: string | null;
  location_preference?: string | null;
  last_reply_at?: string | null;
  follow_up_step?: number | null;
};

const STALE_INITIAL_SCORE = 25;

function hasText(v: unknown): boolean {
  return Boolean(String(v ?? "").trim());
}

/** Approximate n8n scoring from persisted lead fields (used when workflow has not synced score yet). */
export function computeEngagementScore(lead: EngagementScoreInput): number {
  let score = STALE_INITIAL_SCORE;

  if (hasText(lead.last_reply_at)) score += 5;
  if (hasText(lead.bhk_preference)) score += 10;
  if (hasText(lead.location_preference)) score += 10;
  if (hasText(lead.budget)) score += 12;

  const stage = String(lead.stage ?? "").toLowerCase();
  if (["contacted", "qualified", "budget_received", "configuration_sent", "intro_sent"].includes(stage)) {
    score = Math.max(score, 45);
  }
  if (["visit_push", "visit_day_collected", "visit_time_collected"].includes(stage)) {
    score = Math.max(score, 55);
  }
  if (
    stage === "site_visit_booked" ||
    stage === "visit_scheduled" ||
    stage.includes("visit_booked")
  ) {
    score = Math.max(score, 70);
  }
  if (stage === "site_visit_completed" || stage === "visited") {
    score = Math.max(score, 80);
  }

  const step = typeof lead.follow_up_step === "number" ? lead.follow_up_step : Number(lead.follow_up_step ?? 0);
  if (step >= 2) score += 5;
  if (step >= 4) score += 5;

  const status = String(lead.status ?? "").toLowerCase();
  if (status === "hot") score = Math.max(score, 70);
  else if (status === "warm") score = Math.max(score, 50);

  return Math.max(0, Math.min(100, score));
}

/** Prefer DB score when clearly updated; otherwise use computed engagement score. */
export function resolveLeadScore(lead: EngagementScoreInput): number {
  const dbRaw = lead.score;
  const db =
    typeof dbRaw === "number" && !Number.isNaN(dbRaw)
      ? dbRaw
      : dbRaw != null && !Number.isNaN(Number(dbRaw))
        ? Number(dbRaw)
        : null;

  const computed = computeEngagementScore(lead);
  if (db == null) return computed;
  if (db <= STALE_INITIAL_SCORE && computed > db) return computed;
  return Math.max(db, computed);
}
