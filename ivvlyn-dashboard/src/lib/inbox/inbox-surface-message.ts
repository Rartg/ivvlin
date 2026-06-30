import { istDateParts } from "@/lib/site-visits/ist-time";
import { inboxPreviewText } from "@/lib/conversations/thread-map";
import type { N8nMessageRow } from "@/lib/conversations/n8n-messages";
import { formatMessageBodyForDisplay } from "@/lib/messaging/format-message-body";
import {
  SSP_CTWA_PREFILLS,
  normalizeCtwaMessage,
} from "@/lib/automation/ctwa-allowlist";

/** CTWA ad prefills — keep in sync with scripts/ctwa-prefill-config.json */
const CTWA_PREFILL_TEMPLATES = SSP_CTWA_PREFILLS.map((e) =>
  normalizeCtwaMessage(e.prefill),
);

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

/** Placeholder inbound, leaked Claude planning text, etc. — not for inbox preview/sort. */
export function isInboxNoiseMessage(body: string): boolean {
  const t = String(body ?? "").trim();
  if (!t || t === "..." || t === "…") return true;
  const low = t.toLowerCase();
  if (/latest inbound message is missing/i.test(low)) return true;
  if (/could you please provide the latest (customer |inbound )?message/i.test(t)) return true;
  if (/return only message/i.test(low) && /write an authentic/i.test(low)) return true;
  if (/output contract|internal monologue|your entire reply must be only/i.test(low)) return true;
  return false;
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
  const meaningful = sorted.filter((m) => {
    const body = formatMessageBodyForDisplay(String(m.message_body ?? ""));
    return !isInboxNoiseMessage(body);
  });
  if (!meaningful.length) return null;

  const latest = meaningful[0]!;
  const latestBody = formatMessageBodyForDisplay(String(latest.message_body ?? "").trim());

  const leadIsFromPriorDay = !isSameIstDay(leadCreatedAt, new Date().toISOString());
  const latestIsCtwa = isCtwaPrefillMessage(latestBody);

  if (leadIsFromPriorDay && latestIsCtwa) {
    for (const m of meaningful.slice(1)) {
      const body = formatMessageBodyForDisplay(String(m.message_body ?? "").trim());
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
