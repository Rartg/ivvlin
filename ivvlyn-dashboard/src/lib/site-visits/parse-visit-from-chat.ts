/** Parse booked visit day/time and project from WhatsApp-style chat text (EN + Hinglish). */

import { istAddDays, istDateParts, istTimeParts, istWallClockToUtcIso, istWeekday } from "./ist-time";

const DAY_TO_DOW: Record<string, number> = {
  sunday: 0,
  sun: 0,
  ravivar: 0,
  monday: 1,
  mon: 1,
  somwar: 1,
  tuesday: 2,
  tue: 2,
  mangalwar: 2,
  wednesday: 3,
  wed: 3,
  budhwar: 3,
  thursday: 4,
  thu: 4,
  guruwar: 4,
  brihaspativar: 4,
  friday: 5,
  fri: 5,
  shukrwar: 5,
  saturday: 6,
  sat: 6,
  shanivar: 6,
};

const PROJECT_PATTERNS = [
  /\binterested in\s+([^.!\n?]{3,80})/i,
  /\b(?:about|for|at)\s+(Singapore\s+[A-Za-z][A-Za-z\s]{2,40})/i,
  /\b(Singapore\s+(?:One Street|Marina|Miracle|Oracle City|Oracle))\b/i,
  /\b(The Grand Virasat|Luxuria|18th Avenue)\b/i,
];

export type ChatLine = {
  message_body: string;
  created_at?: string;
  sender_type?: string | null;
  direction?: string | null;
};

function cleanProject(raw: string): string {
  return raw
    .replace(/\s*(please|brochure|site visit|details).*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseProjectFromChat(messages: ChatLine[]): string | null {
  const ordered = [...messages].sort(
    (a, b) => new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime(),
  );
  for (const m of ordered) {
    const body = String(m.message_body ?? "").trim();
    if (!body) continue;
    for (const re of PROJECT_PATTERNS) {
      const hit = body.match(re);
      if (hit?.[1]) {
        const p = cleanProject(hit[1]);
        if (p.length >= 3) return p;
      }
    }
  }
  return null;
}

function parseHourMinute(text: string): { hour: number; minute: number } | null {
  const t = text.toLowerCase();
  const baje = t.match(/(\d{1,2})(?::(\d{2}))?\s*(?:baje|bje|baj)/);
  if (baje) {
    let hour = Number(baje[1]);
    const minute = baje[2] ? Number(baje[2]) : 0;
    const afternoon = /\b(din\s*me|dopahar|दोपहर|afternoon|shaam|sham|evening)\b/.test(t);
    const morning = /\b(subah|morning)\b/.test(t);
    if (afternoon && hour >= 1 && hour <= 11) hour += 12;
    if (!morning && !afternoon && hour >= 1 && hour <= 7) hour += 12;
    if (hour >= 0 && hour <= 23) return { hour, minute };
  }
  const clock = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (clock) {
    let hour = Number(clock[1]);
    const minute = clock[2] ? Number(clock[2]) : 0;
    if (clock[3] === "pm" && hour < 12) hour += 12;
    if (clock[3] === "am" && hour === 12) hour = 0;
    return { hour, minute };
  }
  if (/\b(dopahar|दोपहर|afternoon)\b/.test(t)) return { hour: 14, minute: 0 };
  if (/\b(subah|morning)\b/.test(t)) return { hour: 10, minute: 0 };
  if (/\b(shaam|sham|evening)\b/.test(t)) return { hour: 17, minute: 0 };
  return null;
}

function parseDayOfWeek(text: string): number | null {
  const t = text.toLowerCase();
  for (const [key, dow] of Object.entries(DAY_TO_DOW)) {
    if (new RegExp(`\\b${key}\\b`, "i").test(t)) return dow;
  }
  return null;
}

function parseScheduleFromMessageBody(body: string, anchorIso: string): Date | null {
  const bodyLow = body.toLowerCase();
  const dow = parseDayOfWeek(body);
  const hm = parseHourMinute(body);
  const hasRelative = /\b(tomorrow|today|kal|parso)\b/i.test(bodyLow);
  if (dow == null && !hm && !hasRelative) return null;

  let { year, month, day } = istDateParts(anchorIso);

  if (/\btomorrow\b/i.test(bodyLow) || /\bkal\b/i.test(bodyLow)) {
    ({ year, month, day } = istAddDays({ year, month, day }, 1));
  } else if (/\bparso\b/i.test(bodyLow)) {
    ({ year, month, day } = istAddDays({ year, month, day }, 2));
  } else if (/\btoday\b/i.test(bodyLow)) {
    // same IST calendar day
  } else if (dow != null) {
    const curDow = istWeekday(anchorIso);
    let delta = (dow - curDow + 7) % 7;
    if (delta === 0 && hm) {
      const { hour12, minute, period } = istTimeParts(anchorIso);
      let anchorHour = hour12 % 12;
      if (period === "PM") anchorHour += 12;
      const anchorMin = anchorHour * 60 + minute;
      const slotMin = hm.hour * 60 + hm.minute;
      if (slotMin <= anchorMin) delta = 7;
    }
    if (delta === 0 && !hm) delta = 7;
    ({ year, month, day } = istAddDays({ year, month, day }, delta));
  }

  const hour24 = hm?.hour ?? 11;
  const minute = hm?.minute ?? 0;
  return new Date(istWallClockToUtcIso(year, month, day, hour24, minute));
}

/** Merge day + daypart/time from separate lead turns and Vaani confirmations. */
function parseConversationalVisitSlot(messages: ChatLine[], referenceIso?: string): Date | null {
  const ordered = [...messages].sort(
    (a, b) => new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime(),
  );

  for (const m of [...ordered].reverse()) {
    const body = String(m.message_body ?? "");
    const isBot = m.direction === "outbound" || m.sender_type === "vaani_ai";
    if (!isBot) continue;
    if (!/\b(confirm|confirmed|fixed|booked|bilkul|receive karenge|ho jayega|ho gaya|milenge|meet karenge)\b/i.test(body)) {
      continue;
    }
    if (/\?\s*$/.test(body.trim())) continue;
    if (/\b(kab free|prefer karoge|fix kar lete hain|confirm kar lete hain|weekday ya weekend)\b/i.test(body)) {
      continue;
    }
    const anchor = m.created_at ?? referenceIso;
    if (!anchor) continue;
    const slot = parseScheduleFromMessageBody(body, anchor);
    if (slot) return slot;
  }

  const recent = ordered.slice(-14);
  const leadMsgs = recent.filter((m) => m.direction === "inbound" || m.sender_type === "lead");
  let dayBody = "";
  let timeBody = "";
  let anchorIso = referenceIso;

  for (const m of leadMsgs) {
    const body = String(m.message_body ?? "").trim();
    if (!body) continue;
    const low = body.toLowerCase();
    if (parseDayOfWeek(body) || /\b(tomorrow|today|kal|parso|weekend)\b/i.test(low)) {
      dayBody = dayBody ? `${dayBody} ${body}` : body;
      anchorIso = m.created_at ?? anchorIso;
    }
    if (
      /\b(dopahar|दोपहर|afternoon|subah|morning|shaam|sham|evening|\d{1,2}\s*(?:am|pm|baje))\b/i.test(
        low,
      )
    ) {
      timeBody = body;
      anchorIso = m.created_at ?? anchorIso;
    }
  }

  if (dayBody && timeBody) {
    const slot = parseScheduleFromMessageBody(`${dayBody} ${timeBody}`, anchorIso ?? referenceIso ?? new Date().toISOString());
    if (slot) return slot;
  }
  if (dayBody && /\b(dopahar|दोपहर|afternoon|subah|morning)\b/i.test(dayBody)) {
    const slot = parseScheduleFromMessageBody(dayBody, anchorIso ?? referenceIso ?? new Date().toISOString());
    if (slot) return slot;
  }

  const combined = leadMsgs.map((m) => String(m.message_body ?? "")).join(" ");
  if (combined.trim()) {
    const slot = parseScheduleFromMessageBody(
      combined,
      leadMsgs[leadMsgs.length - 1]?.created_at ?? referenceIso ?? new Date().toISOString(),
    );
    if (slot) return slot;
  }

  return null;
}

/** Prefer lead-confirmed slot, then inbound request, then any mention. */
export function parseVisitScheduleFromChat(
  messages: ChatLine[],
  referenceIso?: string,
): Date | null {
  const conversational = parseConversationalVisitSlot(messages, referenceIso);
  if (conversational) return conversational;

  const ref = referenceIso ? new Date(referenceIso) : new Date();
  if (Number.isNaN(ref.getTime())) return null;

  const ordered = [...messages].sort(
    (a, b) => new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime(),
  );

  const candidates = ordered.filter((m) => {
    const body = String(m.message_body ?? "").toLowerCase();
    if (!body) return false;
    const hasDay = Object.keys(DAY_TO_DOW).some((d) => new RegExp(`\\b${d}\\b`, "i").test(body));
    const hasTime = /(\d{1,2})\s*(?:baje|bje|baj|:|\s*(?:am|pm))/.test(body);
    const hasRelative = /\b(tomorrow|today|kal|parso)\b/i.test(body);
    return hasDay || hasTime || hasRelative;
  });

  const prefer = [
    ...[...candidates]
      .reverse()
      .filter((m) => m.sender_type === "vaani_ai" && /confirm|fixed|booked|bilkul/i.test(m.message_body ?? "")),
    ...[...candidates].reverse().filter((m) => m.direction === "inbound" || m.sender_type === "lead"),
    ...[...candidates].reverse(),
  ];

  for (const m of prefer) {
    const anchor = m.created_at ?? referenceIso ?? ref.toISOString();
    const slot = parseScheduleFromMessageBody(String(m.message_body ?? ""), anchor);
    if (slot) return slot;
  }
  return null;
}

/** Latest agreed slot (newest message first) — use when reschedules supersede earlier bookings. */
export function parseLatestVisitScheduleFromChat(
  messages: ChatLine[],
  referenceIso?: string,
): Date | null {
  const rescheduleAt = [...messages]
    .filter((m) => (m.direction === "inbound" || m.sender_type === "lead") && /reschedul/i.test(m.message_body ?? ""))
    .sort((a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime())[0]
    ?.created_at;

  const ordered = [...messages].sort(
    (a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime(),
  );

  for (const m of ordered) {
    const body = String(m.message_body ?? "");
    if (!body.trim()) continue;
    const anchor = m.created_at ?? referenceIso;
    if (!anchor) continue;
    if (rescheduleAt && new Date(anchor).getTime() < new Date(rescheduleAt).getTime()) continue;
    const slot = parseScheduleFromMessageBody(body, anchor);
    if (slot) return slot;
  }

  return null;
}

/** Soft visit window (Hinglish) when no exact day/time was agreed. */
export function parseSoftVisitWindowFromChat(
  messages: ChatLine[],
  referenceIso?: string,
): Date | null {
  const ordered = [...messages].sort(
    (a, b) => new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime(),
  );

  for (let i = ordered.length - 1; i >= 0; i--) {
    const m = ordered[i]!;
    const isLead = m.direction === "inbound" || m.sender_type === "lead";
    if (!isLead) continue;
    const body = String(m.message_body ?? "");
    const t = body.toLowerCase();
    const anchor = m.created_at ? new Date(m.created_at) : referenceIso ? new Date(referenceIso) : new Date();
    if (Number.isNaN(anchor.getTime())) continue;

    const at11Ist = (daysFromAnchor: number) => {
      const parts = istDateParts(anchor);
      const day = istAddDays(parts, daysFromAnchor);
      return new Date(istWallClockToUtcIso(day.year, day.month, day.day, 11, 0));
    };

    if (
      (/din/i.test(t) && /(ek|एक|1[\s-]*2|do|दो)/i.test(t) && /\bdekh/i.test(t)) ||
      /din\s+mein\s+dekh/i.test(t)
    ) {
      return at11Ist(2);
    }
    if (/\bparso\b/i.test(t) && /\b(dekh|visit|aa|aana|free)\b/i.test(t)) return at11Ist(2);
    if (/\bkal\b/i.test(t) && /\b(dekh|visit|aa|aana|free|site)\b/i.test(t)) return at11Ist(1);
    if (/\bweekend\b/i.test(t) && /\b(dekh|visit|free|aa)\b/i.test(t)) {
      const parts = istDateParts(anchor);
      const weekday = istWeekday(anchor);
      const toSat = (6 - weekday + 7) % 7 || 7;
      const sat = istAddDays(parts, toSat);
      return new Date(istWallClockToUtcIso(sat.year, sat.month, sat.day, 11, 0));
    }
  }

  for (let i = ordered.length - 1; i >= 0; i--) {
    const m = ordered[i]!;
    const isBot = m.sender_type === "vaani_ai" || m.direction === "outbound";
    if (!isBot) continue;
    const body = String(m.message_body ?? "").toLowerCase();
    if (!/site visit confirm|visit confirm ho jayega|receive karenge|site par receive/i.test(body)) continue;
    const anchor = m.created_at ? new Date(m.created_at) : new Date();
    const parts = istDateParts(anchor);
    const day = istAddDays(parts, 2);
    return new Date(istWallClockToUtcIso(day.year, day.month, day.day, 11, 0));
  }

  return null;
}

/** Strict day/time first, then soft Hinglish windows. */
export function parseAnyVisitScheduleFromChat(
  messages: ChatLine[],
  referenceIso?: string,
): Date | null {
  return parseVisitScheduleFromChat(messages, referenceIso) ?? parseSoftVisitWindowFromChat(messages, referenceIso);
}
export function looksLikeBookingTimestamp(scheduledAt: string, createdAt: string): boolean {
  const s = new Date(scheduledAt).getTime();
  const c = new Date(createdAt).getTime();
  if (Number.isNaN(s) || Number.isNaN(c)) return false;
  return Math.abs(s - c) < 3 * 60 * 1000;
}
