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
  return raw && INBOX_FILTER_VALUES.includes(raw as InboxQueueFilter)
    ? (raw as InboxQueueFilter)
    : "all";
}

export function buildConversationsPath(leadId: string | null, filter: InboxQueueFilter) {
  const p = new URLSearchParams();
  if (leadId) p.set("leadId", leadId);
  if (filter !== "all") p.set("filter", filter);
  const qs = p.toString();
  return qs ? `/dashboard/conversations?${qs}` : "/dashboard/conversations";
}
