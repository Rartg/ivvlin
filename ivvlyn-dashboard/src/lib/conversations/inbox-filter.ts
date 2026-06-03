export type InboxQueueFilter =
  | "all"
  | "unassigned"
  | "mine"
  | "pinned"
  | "open"
  | "resolved"
  | "unread"
  | "human"
  | "automation";

const INBOX_FILTER_VALUES: InboxQueueFilter[] = [
  "all",
  "unassigned",
  "mine",
  "pinned",
  "open",
  "resolved",
  "unread",
  "human",
  "automation",
];

export function parseInboxFilter(raw: string | undefined): InboxQueueFilter {
  const legacyHidden = new Set<InboxQueueFilter>(["unassigned", "mine", "open", "resolved"]);
  if (raw && INBOX_FILTER_VALUES.includes(raw as InboxQueueFilter)) {
    const f = raw as InboxQueueFilter;
    if (legacyHidden.has(f)) return "all";
    return f;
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
