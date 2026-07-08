/**
 * Recompute lead score/status/stage from full WhatsApp message history.
 * Mirrors n8n Rule-Based Scoring Engine with cumulative persistence across turns.
 */

import { normButtonText, parseButtonTitle } from "@/lib/leads/message-text";
import { normalizeDbStage } from "@/lib/leads/normalize-db-stage";
import { temperatureFromScore } from "@/lib/leads/temperature";
import { hasFirmVisitSchedule, hasFirmVisitScheduleInThread } from "@/lib/leads/visit-signals";
import { matchCtwaPrefill } from "@/lib/automation/ctwa-allowlist";

export type LeadSignals = {
  site_visit_requested: boolean;
  callback_requested: boolean;
  positive_visit_reply: boolean;
  visit_soft_schedule: boolean;
  visit_firm_schedule: boolean;
  price_asked: boolean;
  budget_shared: boolean;
  configuration_shared: boolean;
  location_asked: boolean;
  brochure_requested: boolean;
  possession_asked: boolean;
  availability_asked: boolean;
  timeline_shared: boolean;
  positive_engagement: boolean;
  investment_intent: boolean;
  delay_signal: boolean;
  not_interested: boolean;
  weak_reply: boolean;
  remove_requested: boolean;
  spam_or_abuse: boolean;
};

export type ScoredLeadFields = {
  score: number;
  status: string;
  stage: string;
  bhk_preference: string | null;
  location_preference: string | null;
  budget: string | null;
  last_reply_at: string | null;
  inbound_count: number;
};

const INITIAL_SCORE = 25;

export { hasFirmVisitSchedule, hasFirmVisitScheduleInThread };

function norm(text: string): string {
  return normButtonText(text);
}

function isSyntheticFirstTouchMessage(raw: string): boolean {
  const parsed = parseButtonTitle(raw);
  const text = norm(parsed);
  if (!text) return true;
  if (matchCtwaPrefill(parsed)) return true;
  if (/^meta lead form submission\b/i.test(String(raw || "").trim())) return true;
  if (/^interested in .{2,80}(,\s*)?send me details\b/i.test(parsed.trim())) return true;
  if (/^interested in .{2,80}#[a-z0-9 _-]+$/i.test(parsed.trim())) return true;
  return false;
}

export function detectSignalsFromText(raw: string): Partial<LeadSignals> {
  const text = norm(parseButtonTitle(raw));
  if (!text) return { weak_reply: true };

  const out: Partial<LeadSignals> = {};

  if (/\b(remove|unsubscribe|stop messaging|don't message|dont message|block)\b/.test(text)) {
    out.remove_requested = true;
  }
  if (/\b(spam|abuse|report)\b/.test(text)) out.spam_or_abuse = true;
  if (/\b(not interested|no thanks|nahin chahiye|nahi chahiye|leave me)\b/.test(text)) {
    out.not_interested = true;
  }
  if (/\b(later|after some time|abhi nahi|not now|next month|6 months|dekh leta|dekh leti|dekh lenge baad)\b/.test(text)) {
    out.delay_signal = true;
  }
  if (
    /\b(site visit|visit the site|schedule visit|book visit|dekhna hai|dekh sakte|dekh lenge|dekhte hain|dekhenge|dekhunga|dekhungi|kab aa sakte|when can i visit|come and see|site par|visit kar|aa jayenge|aa sakte ho|milte hain)\b/.test(
      text,
    ) ||
    (/\bdekh/i.test(text) && /\b(din|day|weekend|weekday|kal|parso)\b/i.test(text))
  ) {
    out.site_visit_requested = true;
  }
  if (
    (/din/i.test(text) && /(ek|एक|1[\s-]*2|do|दो)/i.test(text) && /\bdekh/i.test(text)) ||
    /din\s+mein\s+dekh/i.test(text)
  ) {
    out.site_visit_requested = true;
    out.positive_visit_reply = true;
    out.visit_soft_schedule = true;
  }
  if (/\b(weekend|saturday|sunday|shanivar|ravivar)\b/i.test(text)) {
    out.site_visit_requested = true;
    out.visit_soft_schedule = true;
    out.positive_visit_reply = true;
  }
  if (/\b(dopahar|दोपहर|afternoon|subah|morning|shaam|sham|evening)\b/i.test(text)) {
    out.positive_visit_reply = true;
    out.visit_soft_schedule = true;
  }
  if (/\b(tomorrow|today|kal|parso|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(text)) {
    if (hasFirmVisitSchedule(text)) {
      out.visit_firm_schedule = true;
      out.site_visit_requested = true;
    }
  }
  if (hasFirmVisitSchedule(text)) {
    out.visit_firm_schedule = true;
    out.site_visit_requested = true;
  }
  if (
    /\b(call me|callback|phone karo|call back|call karo|pls call|please call)\b/.test(text) ||
    /^(call|call\.|call!)\s*$/i.test(text.trim())
  ) {
    out.callback_requested = true;
  }
  if (/\b(price|pricing|cost|rate|kitne ka|kitna|kitne|emi|per sq|psf|bhk)\b/.test(text)) {
    out.price_asked = true;
  }
  if (/\b(investment|invest ke liye|investment ke liye|invest)\b/.test(text)) {
    out.investment_intent = true;
    out.price_asked = true;
  }
  if (
    /\b(\d+(\.\d+)?\s*(cr|crore|lakh|lac|lakhs)|budget|under \d|around \d)\b/.test(text)
  ) {
    out.budget_shared = true;
  }
  if (/\b(\d\s*bhk|\d\s*bedroom|1rk|2bhk|3bhk|4bhk|configuration)\b/.test(text.replace(/\s/g, ""))) {
    out.configuration_shared = true;
  }
  if (/\b(residential|commercial)\b/.test(text) && text.length < 40) {
    out.configuration_shared = true;
  }
  if (
    /\b(location|google map|maps|address|kahan hai|kaha hai|where is|map link|directions|navlakha|send location)\b/.test(
      text,
    ) ||
    /location of/.test(text)
  ) {
    out.location_asked = true;
  }
  if (
    /\b(brochure|pdf|pamphlet|layout plan|floor plan|send details|share details|view brochure)\b/.test(text) ||
    (/\b(bataiye|batao|dijiye|bhej do|bhejiye)\b/.test(text) &&
      /\b(detail|details|saari|sabhi|pricing|rate|info)\b/.test(text)) ||
    /\b(mujhe details|details chahiye|saari details)\b/.test(text)
  ) {
    out.brochure_requested = true;
  }
  if (/\b(possession|ready to move|rtm|completion)\b/.test(text)) out.possession_asked = true;
  if (/\b(available|availability|units left|inventory)\b/.test(text)) out.availability_asked = true;
  if (/\b(urgent|asap|this month|next week|timeline|jaldi)\b/.test(text)) out.timeline_shared = true;
  if (/\b(yes|ok|okay|sure|interested|sounds good|bhej do|please send|haan|ha|theek|ji)\b/.test(text)) {
    out.positive_engagement = true;
  }
  if (text.length < 4 && !out.location_asked && !out.configuration_shared && !out.callback_requested) {
    out.weak_reply = true;
  }

  return out;
}

export function extractBhkPreference(messages: string[]): string | null {
  for (const raw of [...messages].reverse()) {
    const text = norm(parseButtonTitle(raw));
    const m = text.match(/\b(\d)\s*bhk\b/i) || text.replace(/\s/g, "").match(/\b([1-4])bhk\b/i);
    if (m) return `${m[1]} BHK`;
    if (/\bresidential\b/.test(text) && /\bflat|apartment|home\b/.test(text)) return "Residential";
  }
  return null;
}

export function extractBudget(messages: string[]): string | null {
  for (const raw of [...messages].reverse()) {
    const text = norm(parseButtonTitle(raw));
    const m = text.match(/\b(\d+(?:\.\d+)?)\s*(cr|crore|lakh|lac|lakhs)\b/i);
    if (m) return `${m[1]} ${m[2]}`;
    const u = text.match(/under\s+(\d+(?:\.\d+)?)\s*(cr|crore|lakh|lac)/i);
    if (u) return `Under ${u[1]} ${u[2]}`;
  }
  return null;
}

export function extractLocationPreference(messages: string[]): string | null {
  for (const raw of [...messages].reverse()) {
    const text = norm(parseButtonTitle(raw));
    if (/\b(location|map|address|kahan|where)\b/.test(text)) {
      if (/\bresidential\b/.test(text)) return "Residential location";
      if (/miracle/.test(text)) return "Singapore Miracle";
      if (/luxuria/.test(text)) return "Singapore Luxuria";
      if (/marina/.test(text)) return "Singapore Marina";
      return "Location / map requested";
    }
  }
  return null;
}

function scoreFromSignals(
  baseScore: number,
  signals: Partial<LeadSignals>,
  stage: string,
): number {
  let score = baseScore;

  if (signals.remove_requested || signals.spam_or_abuse) {
    return 0;
  }

  if (signals.site_visit_requested) score += 35;
  if (signals.callback_requested) score += 20;
  if (signals.positive_visit_reply) score += 15;
  if (signals.visit_firm_schedule) score = Math.max(score, 75);
  if (signals.visit_soft_schedule) score = Math.max(score, 72);
  if (signals.price_asked) score += 15;
  if (signals.investment_intent) score += 12;
  if (signals.budget_shared) score += 12;
  if (signals.configuration_shared) score += 10;
  if (signals.location_asked) score += 10;
  if (signals.brochure_requested) score += 10;
  if (signals.possession_asked) score += 10;
  if (signals.availability_asked) score += 10;
  if (signals.timeline_shared) score += 8;
  if (signals.positive_engagement) score += 5;

  if (signals.price_asked && (signals.brochure_requested || signals.investment_intent)) {
    score = Math.max(score, 80);
  }
  if (signals.callback_requested && (signals.price_asked || signals.brochure_requested)) {
    score = Math.max(score, 85);
  }
  if (signals.callback_requested) score = Math.max(score, 75);
  if (signals.investment_intent && signals.brochure_requested) score = Math.max(score, 82);

  if (stage === "site_visit_booked" || stage === "visit_scheduled") score = Math.max(score, 70);
  if (stage === "visit_push" || stage === "site_visit_requested") score = Math.max(score, 68);
  if (stage === "site_visit_completed" || stage === "visited") score = Math.max(score, 80);

  if (signals.delay_signal) score -= 8;
  if (signals.not_interested) score -= 40;

  return Math.max(0, Math.min(100, score));
}

function statusFromScore(score: number, blocked: boolean): string {
  if (blocked) return "dnd";
  return temperatureFromScore(score);
}

function stageFromConversation(
  current: string,
  signals: Partial<LeadSignals>,
  inboundCount: number,
  hasOutboundWelcome: boolean,
): string {
  let stage = current || "new";

  if (signals.remove_requested || signals.spam_or_abuse) return "dnd";
  if (signals.not_interested) return "lost";
  if (signals.visit_firm_schedule) return normalizeDbStage("site_visit_booked");
  if (signals.site_visit_requested || signals.visit_soft_schedule || signals.positive_visit_reply) {
    return normalizeDbStage("visit_push");
  }

  if (stage === "new" && (hasOutboundWelcome || inboundCount > 0)) stage = "contacted";
  if (signals.budget_shared && ["new", "contacted"].includes(stage)) stage = "interested";
  if (signals.configuration_shared && !["site_visit_booked", "site_visit_completed"].includes(stage)) {
    stage = "qualified";
  }
  if (signals.location_asked && stage === "contacted") stage = "qualified";
  if (signals.brochure_requested && stage === "new") stage = "contacted";
  if (signals.investment_intent && ["contacted", "new"].includes(stage)) stage = "qualified";
  if (signals.price_asked && ["contacted", "qualified", "interested"].includes(stage)) {
    stage = "qualified";
  }
  if (signals.callback_requested && ["contacted", "qualified", "interested"].includes(stage)) {
    stage = "qualified";
  }
  if (inboundCount >= 3 && ["contacted", "new"].includes(stage)) stage = "qualified";

  return normalizeDbStage(stage);
}

export type MessageRow = {
  direction?: string | null;
  message_body?: string | null;
  created_at?: string | null;
  sender_type?: string | null;
};

export function scoreLeadFromMessages(
  inbound: MessageRow[],
  outbound: MessageRow[],
  existing?: {
    stage?: string | null;
    score?: number | null;
  },
): ScoredLeadFields {
  const inboundMsgs = inbound
    .filter((m) => {
      const d = String(m.direction ?? "").toLowerCase();
      return d === "inbound" || d === "in";
    })
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));

  const inboundBodies = inboundMsgs.map((m) => String(m.message_body ?? ""));
  const meaningfulInboundMsgs = inboundMsgs.filter((m) => !isSyntheticFirstTouchMessage(String(m.message_body ?? "")));
  const hasOutboundWelcome = outbound.some((m) => String(m.message_body ?? "").length > 40);

  const visitStages = new Set([
    "site_visit_booked",
    "visit_scheduled",
    "visit_push",
    "visit_time_collected",
    "visit_day_collected",
    "site_visit_requested",
  ]);
  let score = INITIAL_SCORE;
  let stage = String(existing?.stage ?? "new").toLowerCase();
  if (meaningfulInboundMsgs.length > 0 && visitStages.has(stage)) {
    stage = "contacted";
  }
  let blocked = false;

  for (const msg of meaningfulInboundMsgs) {
    const signals = detectSignalsFromText(String(msg.message_body ?? ""));
    if (signals.remove_requested || signals.spam_or_abuse) {
      blocked = true;
      score = 0;
      stage = "dnd";
      break;
    }
    score = scoreFromSignals(score, signals, stage);
    stage = stageFromConversation(
      stage,
      signals,
      meaningfulInboundMsgs.length,
      hasOutboundWelcome,
    );
  }

  if (!blocked && meaningfulInboundMsgs.length > 1) {
    score = scoreFromSignals(score, { positive_engagement: true }, stage);
  }

  const allChat: MessageRow[] = [...inboundMsgs, ...outbound];
  if (!blocked && hasFirmVisitScheduleInThread(allChat)) {
    const threadSignals: Partial<LeadSignals> = {
      visit_firm_schedule: true,
      site_visit_requested: true,
      positive_visit_reply: true,
    };
    score = scoreFromSignals(score, threadSignals, stage);
    stage = stageFromConversation(stage, threadSignals, meaningfulInboundMsgs.length, hasOutboundWelcome);
  }

  const lastReply = meaningfulInboundMsgs.length
    ? String(meaningfulInboundMsgs[meaningfulInboundMsgs.length - 1].created_at ?? "")
    : null;

  return {
    score,
    status: statusFromScore(score, blocked),
    stage: normalizeDbStage(stage),
     bhk_preference: extractBhkPreference(inboundBodies),
    location_preference: extractLocationPreference(inboundBodies),
    budget: extractBudget(inboundBodies),
    last_reply_at: lastReply || null,
    inbound_count: meaningfulInboundMsgs.length,
  };
}
