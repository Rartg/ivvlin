import { TEMP_COLD_MAX } from "@/lib/leads/temperature";

function storageKey(clientId: string, userId: string | null): string {
  return `ivvlyn:inbox-opened:v1:${clientId}:${userId ?? "anon"}`;
}

export function readOpenedLeadIds(clientId: string, userId: string | null): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(storageKey(clientId, userId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x) => typeof x === "string"));
  } catch {
    return new Set();
  }
}

export function writeOpenedLeadIds(clientId: string, userId: string | null, ids: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(storageKey(clientId, userId), JSON.stringify([...ids]));
  } catch {
    /* quota / private mode */
  }
}

/** Mark a conversation as opened by this user — clears the unread dot. */
export function markLeadChatOpened(
  clientId: string,
  userId: string | null,
  leadId: string,
): Set<string> {
  const next = readOpenedLeadIds(clientId, userId);
  next.add(leadId);
  writeOpenedLeadIds(clientId, userId, next);
  return next;
}

/** New lead = still at initial score band (≤25) — not yet engaged in scoring. */
export function isNewInboxLead(lead: { score?: number | null }): boolean {
  const score =
    typeof lead.score === "number" && !Number.isNaN(lead.score)
      ? lead.score
      : lead.score != null
        ? Number(lead.score)
        : 0;
  return score <= TEMP_COLD_MAX;
}

/** Blue dot: new lead whose chat this user has never opened. */
export function showInboxUnreadDot(
  lead: { lead_id?: string; score?: number | null },
  openedLeadIds: Set<string>,
): boolean {
  const leadId = String(lead.lead_id ?? "").trim();
  if (!leadId || openedLeadIds.has(leadId)) return false;
  return isNewInboxLead(lead);
}
