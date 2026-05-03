"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Star } from "lucide-react";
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
    setQueueFilter(inboxFilter);
  }, [inboxFilter]);

  useEffect(() => {
    setActiveId(activeLeadId);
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
    return list.filter((i) => (i.lead_name ?? "").toLowerCase().includes(q) || (i.preview ?? "").toLowerCase().includes(q));
  }, [listItems, query, channelTab, queueFilter, currentUserId]);

  const active = listItems.find((i) => i.lead_id === activeId) ?? null;
  const activeThread = activeId ? threadByLead[activeId] ?? [] : [];

  function navigateFilter(next: InboxQueueFilter) {
    setQueueFilter(next);
    router.replace(buildConversationsPath(activeId, next));
  }

  async function openLead(leadId: string) {
    setActiveId(leadId);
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
  const queueAttention =
    qc &&
    (qc.failed > 0 ||
      qc.dead > 0 ||
      qc.pending > 15 ||
      qc.processing > 5 ||
      (typeof lagSec === "number" && lagSec > 120));

  return (
    <div className="flex h-[calc(100dvh)] max-h-[calc(100dvh)] w-full flex-col overflow-hidden p-4">
      {qc ? (
        <div
          className={`mb-3 shrink-0 rounded-xl border px-3 py-2.5 text-[11px] ${
            queueAttention
              ? "border-amber-900/50 bg-amber-950/25 text-amber-100/90"
              : "border-[#262626] bg-[#0c0c0c] text-[#9a9a9a]"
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
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
        <aside className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-[#222] bg-[#0a0a0a] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]">
          <div className="shrink-0 space-y-3 border-b border-[#1f1f1f] bg-[#0d0d0d] p-4">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or message"
              className="h-10 rounded-lg border border-[#2a2a2a] bg-[#111] text-[13px] text-white placeholder:text-[#666] focus-visible:ring-violet-500/30"
            />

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
                        ? "border-violet-500/45 bg-violet-600/18 text-violet-100"
                        : "border-[#2a2a2a] bg-[#141414] text-[#9a9a9a] hover:border-[#3a3a3a] hover:text-[#ccc]",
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
                        ? "border-violet-500/45 bg-violet-600/18 text-violet-100"
                        : "border-[#2a2a2a] bg-[#141414] text-[#888] hover:border-[#3a3a3a] hover:text-[#bbb]",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <ScrollArea className="min-h-0 flex-1">
            <div className="divide-y divide-[#1a1a1a]">
              {filtered.length === 0 ? (
                <div className="p-5 text-[#555] text-[13px]">No conversations in this view.</div>
              ) : (
                filtered.map((i) => (
                  <button
                    key={i.lead_id}
                    className={cn(
                      "w-full px-4 py-3.5 text-left transition-colors",
                      i.lead_id === activeId
                        ? "bg-[#14141a] ring-1 ring-inset ring-violet-500/25"
                        : "bg-transparent hover:bg-[#111]",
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

        <div className="flex min-h-0 flex-col gap-4 lg:flex-row lg:gap-4">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col rounded-xl border border-[#222] bg-[#0a0a0a] p-1 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]">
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
              onLeadUpdated={refreshLeadData}
            />
          </div>
          <div className="w-full shrink-0 lg:w-[300px] lg:min-h-0">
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
              onLeadUpdated={refreshLeadData}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
