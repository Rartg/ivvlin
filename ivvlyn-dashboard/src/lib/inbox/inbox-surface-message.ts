import { istDateParts } from "@/lib/site-visits/ist-time";
import { inboxPreviewText } from "@/lib/conversations/thread-map";
import type { N8nMessageRow } from "@/lib/conversations/n8n-messages";

/** CTWA ad prefills — keep in sync with n8n engagement gate (`patch_vaani_engagement_gate.py`). */
const CTWA_PREFILL_TEMPLATES = [
  "interested in one street, send me details #onestreet",
  "interested in the grand virasat, send me details #grandvirasat",
  "interested in marina, send me details #marina",
  "interested in miracle, send me details #miracle",
  "interested in luxuria, send me details #luxuria",
  "interested in oracle city, send me details #oraclecity",
];

export type InboxSurfaceMessage = {
  preview: string;
  last_activity_at: string;
};

function normMsg(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/\bhii+\b/g, "hi")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?,]+$/g, "");
}

export function isCtwaPrefillMessage(body: string): boolean {
  const n = normMsg(body);
  if (!n) return false;
  return CTWA_PREFILL_TEMPLATES.some((t) => n === t || n.includes(t) || t.includes(n));
}

function istDayKey(iso: string): string {
  const { year, month, day } = istDateParts(iso);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isSameIstDay(a: string, b: string): boolean {
  return istDayKey(a) === istDayKey(b);
}

function msgTime(row: N8nMessageRow): number {
  return new Date(row.created_at || 0).getTime();
}

/**
 * Pick inbox preview + timestamp. Duplicate CTWA taps on an existing lead must not
 * bump the thread to "today" or the top of the list — use the last meaningful message.
 */
export function pickInboxSurfaceFromMessages(
  rows: N8nMessageRow[],
  leadCreatedAt: string,
): InboxSurfaceMessage | null {
  if (!rows.length) return null;

  const sorted = [...rows].sort((a, b) => msgTime(b) - msgTime(a));
  const latest = sorted[0];
  const latestBody = String(latest.message_body ?? "").trim();
  if (!latestBody) return null;

  const leadIsFromPriorDay = !isSameIstDay(leadCreatedAt, new Date().toISOString());
  const latestIsCtwa = isCtwaPrefillMessage(latestBody);

  if (leadIsFromPriorDay && latestIsCtwa) {
    for (const m of sorted.slice(1)) {
      const body = String(m.message_body ?? "").trim();
      if (!body) continue;
      if (!isCtwaPrefillMessage(body) || normMsg(body) !== normMsg(latestBody)) {
        return {
          preview: inboxPreviewText(body),
          last_activity_at: m.created_at || leadCreatedAt,
        };
      }
    }
    return {
      preview: inboxPreviewText(latestBody),
      last_activity_at: leadCreatedAt,
    };
  }

  return {
    preview: inboxPreviewText(latestBody),
    last_activity_at: latest.created_at || leadCreatedAt,
  };
}

export function resolveInboxActivityTimestamp(
  leadCreatedAt: string,
  previewText: string,
  candidateAt: string | null | undefined,
): string {
  const at = candidateAt || leadCreatedAt;
  if (previewText && isCtwaPrefillMessage(previewText) && !isSameIstDay(leadCreatedAt, at)) {
    return leadCreatedAt;
  }
  return at;
}

export function compareInboxItems(
  a: { created_at: string; lead_created_at?: string },
  b: { created_at: string; lead_created_at?: string },
): number {
  const actDiff = new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  if (actDiff !== 0) return actDiff;
  const bCreated = b.lead_created_at ? new Date(b.lead_created_at).getTime() : 0;
  const aCreated = a.lead_created_at ? new Date(a.lead_created_at).getTime() : 0;
  return bCreated - aCreated;
}
