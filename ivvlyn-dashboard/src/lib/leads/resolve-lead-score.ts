import { resolveLeadScore, type EngagementScoreInput } from "@/lib/leads/engagement-score";
import { scoreLeadFromMessages, type MessageRow } from "@/lib/leads/score-from-messages";
import { temperatureFromScore } from "@/lib/leads/temperature";

export type LeadScoreContext = EngagementScoreInput & {
  inboundMessages?: MessageRow[];
  outboundMessages?: MessageRow[];
};

/** Effective score: message history first, then lead fields, then DB. */
export function resolveLeadScoreWithContext(lead: LeadScoreContext): number {
  if (lead.inboundMessages?.length) {
    const scored = scoreLeadFromMessages(lead.inboundMessages, lead.outboundMessages ?? [], lead);
    return scored.score;
  }
  return resolveLeadScore(lead);
}

export function enrichLeadWithMessageScore<T extends LeadScoreContext>(
  lead: T,
): T & { score: number; status: string; stage: string } {
  if (!lead.inboundMessages?.length) {
    const score = resolveLeadScore(lead);
    return {
      ...lead,
      score,
      status: temperatureFromScore(score),
      stage: String(lead.stage ?? "new"),
    };
  }

  const scored = scoreLeadFromMessages(lead.inboundMessages, lead.outboundMessages ?? [], lead);
  const dbScore = typeof lead.score === "number" ? lead.score : null;
  const score = dbScore != null && dbScore > scored.score ? dbScore : scored.score;

  return {
    ...lead,
    score,
    status: temperatureFromScore(score),
    stage: scored.stage,
    bhk_preference: lead.bhk_preference || scored.bhk_preference,
    location_preference: lead.location_preference || scored.location_preference,
    budget: lead.budget || scored.budget,
    last_reply_at: lead.last_reply_at || scored.last_reply_at,
  };
}
