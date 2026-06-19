/**
 * Visit intent detection from single messages and multi-turn WhatsApp threads.
 */

import { normButtonText } from "@/lib/leads/message-text";

export type VisitChatLine = {
  message_body?: string | null;
  created_at?: string | null;
  sender_type?: string | null;
  direction?: string | null;
};

function norm(raw: string): string {
  return normButtonText(raw);
}

export function hasDaypart(text: string): boolean {
  return /\b(dopahar|दोपहर|afternoon|subah|morning|shaam|sham|evening|din me|din mein)\b/i.test(text);
}

export function hasVisitDay(text: string): boolean {
  return (
    /\b(tomorrow|today|kal|parso|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday|shanivar|ravivar|somwar|mangalwar)\b/i.test(
      text,
    ) || /\b(sat|sun|mon|tue|wed|thu|fri)\b/i.test(text)
  );
}

export function hasVisitTime(text: string): boolean {
  return (
    /\b(\d{1,2})\s*(?:am|pm|baje|baj)\b/i.test(text) ||
    /\b\d{1,2}:\d{2}\b/.test(text) ||
    hasDaypart(text)
  );
}

/** Firm slot in a single inbound message (day + time/daypart, or explicit book). */
export function hasFirmVisitSchedule(raw: string): boolean {
  const text = norm(raw);
  if (!text) return false;
  if (
    (/din/i.test(text) && /(ek|एक|1[\s-]*2|do|दो)/i.test(text) && /\bdekh/i.test(text)) ||
    /din\s+mein\s+dekh/i.test(text)
  ) {
    return false;
  }
  const hasDay = hasVisitDay(text);
  const hasTime = hasVisitTime(text);
  const explicitBook = /\b(book|schedule)\s*(a\s*)?(site\s*)?visit\b/i.test(text);
  if (explicitBook && (hasDay || hasTime)) return true;
  if (hasDay && hasTime) return true;
  return false;
}

function isLeadMessage(m: VisitChatLine): boolean {
  const d = String(m.direction ?? "").toLowerCase();
  return d === "inbound" || d === "in" || m.sender_type === "lead";
}

function isBotMessage(m: VisitChatLine): boolean {
  const d = String(m.direction ?? "").toLowerCase();
  return d === "outbound" || m.sender_type === "vaani_ai";
}

function vaaniConfirmedVisit(body: string): boolean {
  const t = norm(body);
  if (!t) return false;
  if (/\?\s*$/.test(String(body || "").trim())) return false;
  if (
    /\b(kab free|prefer karoge|fix kar lete hain|confirm kar lete hain|kar sakte hain|aana chahenge|better rahega|mil sakta hai|kab time|weekday ya weekend)\b/i.test(
      t,
    )
  ) {
    return false;
  }
  if (
    /\b(visit confirm ho gaya|confirmed for|booked for|fixed for|receive karenge|confirm ho jayega|slot fix ho gaya|milenge)\b/i.test(
      t,
    )
  ) {
    return hasVisitDay(t) || hasVisitTime(t);
  }
  return hasVisitDay(t) && hasVisitTime(t) && /\b(confirm|confirmed|booked|fixed|bilkul)\b/i.test(t);
}

/** Multi-turn booking: Saturday + afternoon in separate messages, Vaani confirmation, etc. */
export function hasFirmVisitScheduleInThread(messages: VisitChatLine[]): boolean {
  if (!messages.length) return false;

  const ordered = [...messages].sort(
    (a, b) => new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime(),
  );

  for (const m of ordered) {
    if (isLeadMessage(m) && hasFirmVisitSchedule(String(m.message_body ?? ""))) return true;
    if (isBotMessage(m) && vaaniConfirmedVisit(String(m.message_body ?? ""))) return true;
  }

  const recent = ordered.slice(-14);
  const leadBodies = recent.filter(isLeadMessage).map((m) => norm(String(m.message_body ?? "")));
  const combined = leadBodies.join(" ");

  if (hasVisitDay(combined) && hasVisitTime(combined)) return true;

  // Weekend → Saturday/Sunday → daypart → Ok
  const hasWeekendFlow =
    /\bweekend\b/i.test(combined) &&
    /\b(saturday|sunday|shanivar|ravivar)\b/i.test(combined) &&
    (hasDaypart(combined) || leadBodies.some((t) => /^(ok|yes|haan|ha|theek|ji)\.?$/i.test(t.trim())));

  if (hasWeekendFlow) return true;

  // Kal/tomorrow + morning/afternoon + affirmative
  if (
    /\b(kal|tomorrow|aaj ke baad)\b/i.test(combined) &&
    hasDaypart(combined) &&
    leadBodies.some((t) => /^(ok|yes|haan|ha|theek|ji)\.?$/i.test(t.trim()))
  ) {
    return true;
  }

  // Split day + daypart across recent lead turns
  let sawDay = false;
  let sawDaypart = false;
  for (const t of leadBodies.slice(-6)) {
    if (hasVisitDay(t)) sawDay = true;
    if (hasDaypart(t)) sawDaypart = true;
    if (sawDay && sawDaypart) return true;
  }

  return false;
}
