export type InboxQueueFilter = "all" | "pinned" | "follow_up" | "site_visit";

/** Legacy URL values from older inbox chips — map to "all". */
const LEGACY_INBOX_FILTERS = new Set([
  "unassigned",
  "mine",
  "open",
  "resolved",
  "unread",
  "human",
  "automation",
]);

const INBOX_FILTER_VALUES: InboxQueueFilter[] = ["all", "pinned", "follow_up", "site_visit"];

export function leadIsInFollowUpInbox(
  followUpStep: number | null | undefined,
  followUpPaused: boolean | null | undefined,
): boolean {
  const step =
    typeof followUpStep === "number" && !Number.isNaN(followUpStep)
      ? followUpStep
      : Number(followUpStep ?? 0);
  if (step < 1 || step > 6) return false;
  return !followUpPaused;
}

export function parseInboxFilter(raw: string | undefined): InboxQueueFilter {
  if (raw && LEGACY_INBOX_FILTERS.has(raw)) return "all";
  if (raw && INBOX_FILTER_VALUES.includes(raw as InboxQueueFilter)) {
    return raw as InboxQueueFilter;
  }
  return "all";
}

export function buildConversationsPath(leadId: string | null, filter: InboxQueueFilter) {
  const p = new URLSearchParams();
  if (leadId) p.set("leadId", leadId);
  if (filter !== "all") p.set("filter", filter);
  const qs = p.toString();
  return qs ? `/dashboard/conversations?${qs}` : "/dashboard/conversations";
}

/** Update inbox URL without triggering a Next.js RSC navigation (avoids full list refetch + blink). */
export function syncConversationsUrl(leadId: string | null, filter: InboxQueueFilter) {
  if (typeof window === "undefined") return;
  const path = buildConversationsPath(leadId, filter);
  window.history.replaceState(window.history.state, "", path);
}
