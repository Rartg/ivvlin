"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Settings2, Star } from "lucide-react";
import type { Channel } from "@/lib/types";
import type { ThreadMessage } from "@/components/dashboard/ConversationThread";
import ConversationThread from "@/components/dashboard/ConversationThread";
import InboxTeamPanel, { type TeamMember } from "@/components/dashboard/conversations/InboxTeamPanel";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { isLatestConversationResolved, leadNeedsReply } from "@/lib/inbox/lead-filters";
import { cn } from "@/lib/utils";
import type { MessagingInsights } from "@/lib/inbox/messaging-insights";
import type { OutboundJobQueueCounts } from "@/lib/inbox/messaging-queue-counts";
import { buildConversationsPath, type InboxQueueFilter } from "@/lib/conversations/inbox-filter";

export type { InboxQueueFilter } from "@/lib/conversations/inbox-filter";
export { parseInboxFilter, buildConversationsPath } from "@/lib/conversations/inbox-filter";

type LeadThreadListItem = {
  lead_id: string;
  lead_name: string | null;
  phone: string | null;
  email: string | null;
  channel: Channel;
  preview: string | null;
  created_at: string;
  score: number | null;
  mode: "ai" | "human";
  assigned_to_user_id: string | null;
  inbox_starred: boolean;
  first_response_due_at: string | null;
  inbox_locked_until: string | null;
  inbox_locked_by: string | null;
  last_customer_message_at: string | null;
  last_agent_response_at: string | null;
  latest_conversation_status: string | null;
};

type Props = {
  clientId: string;
  items: LeadThreadListItem[];
  activeLeadId: string | null;
  threadMessages: ThreadMessage[];
  team: TeamMember[];
  currentUserId: string | null;
  inboxFilter: InboxQueueFilter;
  /** Server-provided queue + lag + webhook/dead samples (service role + tenant). */
  messagingInsights?: MessagingInsights | null;
};

const CHANNEL_OPTIONS = [
  { value: "all" as const, label: "All" },
  { value: "whatsapp" as const, label: "WhatsApp" },
  { value: "instagram" as const, label: "Instagram" },
];

const QUEUE_CHIPS: { value: InboxQueueFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unassigned", label: "Unassigned" },
  { value: "mine", label: "Mine" },
  { value: "pinned", label: "Pinned" },
  { value: "open", label: "Open" },
  { value: "resolved", label: "Resolved" },
  { value: "unread", label: "Unread" },
  { value: "human", label: "Human" },
  { value: "automation", label: "AI" },
];

export default function ConversationsClient({
  clientId,
  items,
  activeLeadId,
  threadMessages,
  team,
  currentUserId,
  inboxFilter,
  messagingInsights = null,
}: Props) {
  const router = useRouter();

  const [listItems, setListItems] = useState(items);
  const [query, setQuery] = useState("");
  const [channelTab, setChannelTab] = useState<"all" | "whatsapp" | "instagram">("all");
  const [queueFilter, setQueueFilter] = useState<InboxQueueFilter>(inboxFilter);
  const [activeId, setActiveId] = useState<string | null>(activeLeadId);
  const [threadByLead, setThreadByLead] = useState<Record<string, ThreadMessage[]>>(() =>
    activeLeadId ? { [activeLeadId]: threadMessages } : {}
  );
  const [loadingThread, setLoadingThread] = useState(false);
  const [liveInsights, setLiveInsights] = useState<MessagingInsights | null>(() => messagingInsights ?? null);
  const [deepSearchLeadIds, setDeepSearchLeadIds] = useState<Set<string> | null>(null);
  const [searchingHistory, setSearchingHistory] = useState(false);
  const [showMobileThread, setShowMobileThread] = useState<boolean>(Boolean(activeLeadId));
  const [showMobileTeamPanel, setShowMobileTeamPanel] = useState(false);

  useEffect(() => {
    setLiveInsights(messagingInsights ?? null);
  }, [messagingInsights]);

  const refreshMessagingInsights = useCallback(async () => {
    if (clientId === "demo-client" || !currentUserId) return;
    const res = await fetch("/api/inbox/messaging-insights", { credentials: "include" });
    const d = (await res.json().catch(() => ({}))) as { ok?: boolean; insights?: MessagingInsights };
    if (res.ok && d.ok && d.insights) setLiveInsights(d.insights);
  }, [clientId, currentUserId]);

  useEffect(() => {
    if (clientId === "demo-client" || !currentUserId) return;
    const id = window.setInterval(() => void refreshMessagingInsights(), 45_000);
    const t0 = window.setTimeout(() => void refreshMessagingInsights(), 8_000);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(t0);
    };
  }, [clientId, currentUserId, refreshMessagingInsights]);

  useEffect(() => {
    setListItems(items);
  }, [items]);

  useEffect(() => {
    if (clientId === "demo-client") {
      setDeepSearchLeadIds(null);
      return;
    }
    const q = query.trim();
    if (q.length < 2) {
      setDeepSearchLeadIds(null);
      setSearchingHistory(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearchingHistory(true);
      const res = await fetch(`/api/inbox/search-leads?q=${encodeURIComponent(q)}`, { credentials: "include" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; lead_ids?: string[] };
      if (cancelled) return;
      if (res.ok && d.ok && Array.isArray(d.lead_ids)) {
        setDeepSearchLeadIds(new Set(d.lead_ids));
      } else {
        setDeepSearchLeadIds(new Set());
      }
      setSearchingHistory(false);
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setSearchingHistory(false);
    };
  }, [clientId, query]);

  useEffect(() => {
    setQueueFilter(inboxFilter);
  }, [inboxFilter]);

  useEffect(() => {
    setActiveId(activeLeadId);
    setShowMobileThread(Boolean(activeLeadId));
    if (activeLeadId) {
      setThreadByLead((prev) => ({ ...prev, [activeLeadId]: threadMessages }));
    }
  }, [activeLeadId, threadMessages]);

  useEffect(() => {
    if (clientId === "demo-client" || !currentUserId) return;
    const ping = () => void fetch("/api/inbox/presence", { method: "POST", credentials: "include" }).catch(() => null);
    ping();
    const id = window.setInterval(ping, 60_000);
    return () => window.clearInterval(id);
  }, [clientId, currentUserId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = listItems;
    if (channelTab !== "all") list = list.filter((i) => i.channel === channelTab);
    if (queueFilter === "unassigned") list = list.filter((i) => !i.assigned_to_user_id);
    if (queueFilter === "mine" && currentUserId) list = list.filter((i) => i.assigned_to_user_id === currentUserId);
    if (queueFilter === "mine" && !currentUserId) list = [];
    if (queueFilter === "open") {
      list = list.filter((i) => !isLatestConversationResolved(i.latest_conversation_status));
    }
    if (queueFilter === "resolved") {
      list = list.filter((i) => isLatestConversationResolved(i.latest_conversation_status));
    }
    if (queueFilter === "unread") {
      list = list.filter((i) => leadNeedsReply(i));
    }
    if (queueFilter === "pinned") {
      list = list.filter((i) => i.inbox_starred);
    }
    if (queueFilter === "human") list = list.filter((i) => i.mode === "human");
    if (queueFilter === "automation") list = list.filter((i) => i.mode === "ai");
    if (!q.length) return list;
    return list.filter((i) => {
      const basic = (i.lead_name ?? "").toLowerCase().includes(q) || (i.preview ?? "").toLowerCase().includes(q);
      if (basic) return true;
      if (!deepSearchLeadIds) return false;
      return deepSearchLeadIds.has(i.lead_id);
    });
  }, [listItems, query, channelTab, queueFilter, currentUserId, deepSearchLeadIds]);

  const active = listItems.find((i) => i.lead_id === activeId) ?? null;
  const activeThread = activeId ? threadByLead[activeId] ?? [] : [];

  function navigateFilter(next: InboxQueueFilter) {
    setQueueFilter(next);
    router.replace(buildConversationsPath(activeId, next));
  }

  async function openLead(leadId: string) {
    setActiveId(leadId);
    setShowMobileThread(true);
    setShowMobileTeamPanel(false);
    router.replace(buildConversationsPath(leadId, queueFilter));

    if (threadByLead[leadId]?.length) return;

    if (clientId === "demo-client") {
      setThreadByLead((prev) => ({
        ...prev,
        [leadId]: [
          {
            id: `demo-in-${leadId}`,
            created_at: "2026-04-30T09:00:00.000Z",
            direction: "inbound",
            message: "Hi, can I get details and price?",
            is_automated: false,
            channel: "whatsapp",
            status: "read",
          },
          {
            id: `demo-out-${leadId}`,
            created_at: "2026-04-30T09:01:00.000Z",
            direction: "outbound",
            message: "Absolutely. Sharing brochure and availability now.",
            is_automated: true,
            channel: "whatsapp",
            status: "delivered",
          },
        ],
      }));
      return;
    }

    setLoadingThread(true);
    try {
      const res = await fetch(`/api/inbox/thread?leadId=${encodeURIComponent(leadId)}`, {
        credentials: "include",
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; messages?: ThreadMessage[] };
      const msgs = res.ok && d.ok && Array.isArray(d.messages) ? d.messages : [];
      setThreadByLead((prev) => ({ ...prev, [leadId]: msgs }));
    } finally {
      setLoadingThread(false);
    }
  }

  function refreshLeadData() {
    router.refresh();
  }

  const qc: OutboundJobQueueCounts | null = liveInsights?.counts ?? null;
  const lagSec = liveInsights?.pending_lag_seconds;
  const avgSendSec = liveInsights?.avg_enqueue_to_sent_seconds ?? null;
  const p95SendSec = liveInsights?.p95_enqueue_to_sent_seconds ?? null;
  const deliveryFreshSec = liveInsights?.delivery_status_freshness_seconds ?? null;
  const queueAttention =
    qc &&
    (qc.failed > 0 ||
      qc.dead > 0 ||
      qc.pending > 15 ||
      qc.processing > 5 ||
      (typeof lagSec === "number" && lagSec > 120) ||
      (typeof p95SendSec === "number" && p95SendSec > 25));

  return (
    <div className="flex h-[calc(100dvh)] max-h-[calc(100dvh)] w-full flex-col overflow-hidden bg-[radial-gradient(circle_at_20%_0%,rgba(139,92,246,0.12),transparent_45%),radial-gradient(circle_at_80%_10%,rgba(56,189,248,0.08),transparent_35%),#050507] p-2 sm:p-4">
      {qc ? (
        <div
          className={`mb-3 shrink-0 rounded-xl border px-3 py-2.5 text-[11px] ${
            queueAttention
              ? "border-amber-700/40 bg-amber-500/10 text-amber-100/90 backdrop-blur-xl"
              : "border-white/10 bg-white/5 text-[#c2c2c2] backdrop-blur-xl"
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className={queueAttention ? "font-medium text-amber-50/95" : "text-[#ccc]"}>Outbound queue</span>
            <span>
              pending <strong className="font-medium text-white">{qc.pending}</strong>
            </span>
            <span>
              processing <strong className="font-medium text-white">{qc.processing}</strong>
            </span>
            <span>
              failed <strong className="font-medium text-white">{qc.failed}</strong>
            </span>
            <span>
              dead <strong className="font-medium text-white">{qc.dead}</strong>
            </span>
            {typeof lagSec === "number" ? (
              <span title="Age of oldest pending job">
                lag <strong className="font-medium text-white">{lagSec}s</strong>
              </span>
            ) : (
              <span className="text-[#666]">lag —</span>
            )}
            {typeof avgSendSec === "number" ? (
              <span title="Average enqueue to sent (recent sample)">
                avg send <strong className="font-medium text-white">{avgSendSec}s</strong>
              </span>
            ) : (
              <span className="text-[#666]">avg send —</span>
            )}
            {typeof p95SendSec === "number" ? (
              <span title="95th percentile enqueue to sent (recent sample)">
                p95 send <strong className="font-medium text-white">{p95SendSec}s</strong>
              </span>
            ) : (
              <span className="text-[#666]">p95 send —</span>
            )}
            {typeof deliveryFreshSec === "number" ? (
              <span title="Age of most recent delivery status update">
                status freshness <strong className="font-medium text-white">{deliveryFreshSec}s</strong>
              </span>
            ) : (
              <span className="text-[#666]">status freshness —</span>
            )}
            <Link
              href="/dashboard/messaging"
              className="ml-auto rounded-lg border border-violet-900/40 bg-violet-950/20 px-2.5 py-1 text-[10px] text-violet-200/90 hover:border-violet-700/50 hover:bg-violet-950/35"
            >
              DLQ &amp; webhooks
            </Link>
          </div>
          {liveInsights &&
          (liveInsights.recent_failed.length > 0 ||
            liveInsights.webhook_events_24h.some((w) => w.outcome !== "ok")) ? (
            <details className="mt-2 border-t border-[#2a2a2a] pt-2 text-[10px] text-[#aaa]">
              <summary className="cursor-pointer text-[#888]">Recent failures &amp; webhook skips</summary>
              <ul className="mt-1 space-y-1 font-mono">
                {liveInsights.recent_failed.slice(0, 4).map((j) => (
                  <li key={j.id}>
                    job {j.id.slice(0, 8)}… lead {j.lead_id}{" "}
                    {j.last_error ? <span className="text-amber-200/90">— {j.last_error.slice(0, 120)}</span> : null}
                  </li>
                ))}
                {liveInsights.webhook_events_24h
                  .filter((w) => w.outcome !== "ok")
                  .slice(0, 6)
                  .map((w) => (
                    <li key={w.id}>
                      {w.source} {w.event_kind} ({w.outcome})
                      {w.error_message ? ` — ${w.error_message.slice(0, 80)}` : ""}
                    </li>
                  ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-hidden sm:gap-4 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
        <aside
          className={cn(
            "flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/5 backdrop-blur-xl shadow-[0_10px_30px_rgba(0,0,0,0.35)]",
            showMobileThread ? "hidden lg:flex" : "flex"
          )}
        >
          <div className="shrink-0 space-y-3 border-b border-white/10 bg-white/[0.03] p-4">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or message"
              className="h-10 rounded-lg border border-white/15 bg-white/5 text-[13px] text-white placeholder:text-[#8b8b8b] focus-visible:ring-violet-500/30"
            />
            {searchingHistory && query.trim().length >= 2 ? (
              <div className="text-[10px] text-[#8f8f8f]">Searching full history...</div>
            ) : null}

            <div>
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5c5c5c]">
                Channel
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {CHANNEL_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setChannelTab(opt.value)}
                    className={cn(
                      "shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors",
                      channelTab === opt.value
                        ? "border-violet-400/45 bg-violet-500/20 text-violet-100"
                        : "border-white/15 bg-white/5 text-[#b4b4b4] hover:border-white/25 hover:text-[#ddd]",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5c5c5c]">
                Inbox
              </div>
              <div className="flex max-h-[72px] flex-wrap gap-1.5 overflow-y-auto pr-0.5 [-ms-overflow-style:none] [scrollbar-width:thin]">
                {QUEUE_CHIPS.map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => navigateFilter(value)}
                    className={cn(
                      "shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-medium transition-colors",
                      queueFilter === value
                        ? "border-violet-400/45 bg-violet-500/20 text-violet-100"
                        : "border-white/15 bg-white/5 text-[#aaa] hover:border-white/25 hover:text-[#ddd]",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <ScrollArea className="min-h-0 flex-1">
            <div className="divide-y divide-white/5">
              {filtered.length === 0 ? (
                <div className="p-5 text-[#555] text-[13px]">No conversations in this view.</div>
              ) : (
                filtered.map((i) => (
                  <button
                    key={i.lead_id}
                    className={cn(
                      "w-full px-4 py-3.5 text-left transition-colors",
                      i.lead_id === activeId
                        ? "bg-white/10 ring-1 ring-inset ring-violet-400/35"
                        : "bg-transparent hover:bg-white/[0.06]",
                    )}
                    onClick={() => void openLead(i.lead_id)}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        {i.inbox_starred ? (
                          <Star size={12} className="shrink-0 text-amber-400 fill-amber-400" aria-hidden />
                        ) : null}
                        <div className="truncate text-[13px] font-medium text-white">{i.lead_name ?? "Lead"}</div>
                        <span
                          className={`shrink-0 rounded px-1.5 py-px text-[9px] font-medium uppercase tracking-wide border ${
                            i.mode === "human"
                              ? "border-sky-800/80 text-sky-200/95 bg-sky-950/35"
                              : "border-[#333] text-[#777]"
                          }`}
                          title={i.mode === "human" ? "Manual / human takeover" : "Automation (AI) mode"}
                        >
                          {i.mode === "human" ? "Human" : "AI"}
                        </span>
                        {leadNeedsReply(i) ? (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-sky-500" title="Needs reply" aria-hidden />
                        ) : null}
                      </div>
                      <div className="whitespace-nowrap text-[11px] text-[#888]">
                        {typeof i.score === "number" ? i.score : "—"}
                      </div>
                    </div>
                    <div className="mt-1 truncate text-[12px] text-[#777]">{i.preview ?? "—"}</div>
                  </button>
                ))
              )}
            </div>
          </ScrollArea>
        </aside>

        <div className={cn("min-h-0 flex-col gap-2 sm:gap-4 lg:flex lg:flex-row lg:gap-4", showMobileThread ? "flex" : "hidden lg:flex")}>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl border border-white/10 bg-white/5 p-1 backdrop-blur-xl shadow-[0_10px_30px_rgba(0,0,0,0.35)]">
            <div className="flex items-center justify-between border-b border-white/10 px-2 py-1.5 lg:hidden">
              <button
                type="button"
                onClick={() => {
                  setShowMobileThread(false);
                  setShowMobileTeamPanel(false);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-[#d7d7d7]"
              >
                <ChevronLeft size={14} />
                Back
              </button>
              <button
                type="button"
                onClick={() => setShowMobileTeamPanel(true)}
                className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-[#d7d7d7]"
              >
                <Settings2 size={13} />
                Actions
              </button>
            </div>
            <ConversationThread
              clientId={clientId}
              lead={
                active
                  ? {
                      lead_id: active.lead_id,
                      lead_name: active.lead_name,
                      phone: active.phone,
                      email: active.email,
                      channel: active.channel,
                      last_customer_message_at: active.last_customer_message_at,
                    }
                  : null
              }
              messages={activeThread}
              mode={active?.mode ?? "ai"}
              loading={loadingThread}
              onMessageSent={(leadId, preview) => {
                setListItems((prev) => prev.map((x) => (x.lead_id === leadId ? { ...x, preview } : x)));
              }}
              onMessagingActivity={() => void refreshMessagingInsights()}
              onLeadPatched={(patch) => {
                setListItems((prev) =>
                  prev.map((x) =>
                    x.lead_id === active?.lead_id
                      ? {
                          ...x,
                          ...(patch.mode ? { mode: patch.mode } : {}),
                        }
                      : x
                  )
                );
              }}
              onLeadUpdated={refreshLeadData}
            />
          </div>
          <div className="hidden w-full shrink-0 lg:block lg:w-[300px] lg:min-h-0">
            <InboxTeamPanel
              clientId={clientId}
              leadId={active?.lead_id ?? null}
              currentUserId={currentUserId}
              team={team}
              assignedToUserId={active?.assigned_to_user_id ?? null}
              inboxStarred={active?.inbox_starred ?? false}
              latestConversationStatus={active?.latest_conversation_status ?? null}
              firstResponseDueAt={active?.first_response_due_at ?? null}
              inboxLockedUntil={active?.inbox_locked_until ?? null}
              inboxLockedBy={active?.inbox_locked_by ?? null}
              onLeadPatched={(patch) => {
                setListItems((prev) =>
                  prev.map((x) =>
                    x.lead_id === active?.lead_id
                      ? {
                          ...x,
                          ...(patch.inbox_starred !== undefined ? { inbox_starred: patch.inbox_starred } : {}),
                          ...(patch.assigned_to_user_id !== undefined
                            ? { assigned_to_user_id: patch.assigned_to_user_id }
                            : {}),
                          ...(patch.latest_conversation_status !== undefined
                            ? { latest_conversation_status: patch.latest_conversation_status }
                            : {}),
                          ...(patch.inbox_locked_until !== undefined ? { inbox_locked_until: patch.inbox_locked_until } : {}),
                          ...(patch.inbox_locked_by !== undefined ? { inbox_locked_by: patch.inbox_locked_by } : {}),
                        }
                      : x
                  )
                );
              }}
            />
          </div>
        </div>
      </div>
      {showMobileTeamPanel ? (
        <>
          <button
            type="button"
            aria-label="Close actions panel"
            className="fixed inset-0 z-40 bg-black/60 lg:hidden"
            onClick={() => setShowMobileTeamPanel(false)}
          />
          <div className="fixed inset-x-0 bottom-0 z-50 max-h-[78dvh] rounded-t-2xl border border-white/10 bg-[#09090b] p-2 shadow-2xl lg:hidden">
            <div className="mx-auto mb-2 h-1 w-12 rounded-full bg-white/20" />
            <div className="max-h-[70dvh] overflow-y-auto">
              <InboxTeamPanel
                clientId={clientId}
                leadId={active?.lead_id ?? null}
                currentUserId={currentUserId}
                team={team}
                assignedToUserId={active?.assigned_to_user_id ?? null}
                inboxStarred={active?.inbox_starred ?? false}
                latestConversationStatus={active?.latest_conversation_status ?? null}
                firstResponseDueAt={active?.first_response_due_at ?? null}
                inboxLockedUntil={active?.inbox_locked_until ?? null}
                inboxLockedBy={active?.inbox_locked_by ?? null}
                onLeadPatched={(patch) => {
                  setListItems((prev) =>
                    prev.map((x) =>
                      x.lead_id === active?.lead_id
                        ? {
                            ...x,
                            ...(patch.inbox_starred !== undefined ? { inbox_starred: patch.inbox_starred } : {}),
                            ...(patch.assigned_to_user_id !== undefined
                              ? { assigned_to_user_id: patch.assigned_to_user_id }
                              : {}),
                            ...(patch.latest_conversation_status !== undefined
                              ? { latest_conversation_status: patch.latest_conversation_status }
                              : {}),
                            ...(patch.inbox_locked_until !== undefined ? { inbox_locked_until: patch.inbox_locked_until } : {}),
                            ...(patch.inbox_locked_by !== undefined ? { inbox_locked_by: patch.inbox_locked_by } : {}),
                          }
                        : x
                    )
                  );
                }}
              />
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
