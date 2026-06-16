"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, Settings2, Star } from "lucide-react";
import type { Channel } from "@/lib/types";
import type { ThreadMessage } from "@/components/dashboard/ConversationThread";
import ConversationThread from "@/components/dashboard/ConversationThread";
import InboxTeamPanel, { type TeamMember } from "@/components/dashboard/conversations/InboxTeamPanel";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { isLatestConversationResolved } from "@/lib/inbox/lead-filters";
import {
  markLeadChatOpened,
  readOpenedLeadIds,
  showInboxUnreadDot,
} from "@/lib/inbox/opened-leads";
import { cn } from "@/lib/utils";
import { buildConversationsPath, type InboxQueueFilter } from "@/lib/conversations/inbox-filter";
import RelativeTime from "@/components/ui/relative-time";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { fetchLatestN8nPreviewsByLeadUuid, n8nMessageToThreadMessage, type N8nMessageRow } from "@/lib/conversations/n8n-messages";
import { isInternalInboxMarker, inboxPreviewFromRow, inboxPreviewText, type ConversationRowInput } from "@/lib/conversations/thread-map";

export type { InboxQueueFilter } from "@/lib/conversations/inbox-filter";
export { parseInboxFilter, buildConversationsPath } from "@/lib/conversations/inbox-filter";

type LeadThreadListItem = {
  lead_id: string;
  /** `leads.id` uuid for n8n `messages` live subscription */
  lead_uuid?: string | null;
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
  inbox_status: string | null;
};

type Props = {
  clientId: string;
  items: LeadThreadListItem[];
  activeLeadId: string | null;
  threadMessages: ThreadMessage[];
  team: TeamMember[];
  currentUserId: string | null;
  inboxFilter: InboxQueueFilter;
};

const CHANNEL_OPTIONS = [
  { value: "all" as const, label: "All" },
  { value: "whatsapp" as const, label: "WhatsApp" },
  { value: "instagram" as const, label: "Instagram" },
];

const QUEUE_CHIPS: { value: InboxQueueFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "pinned", label: "Pinned" },
  { value: "unread", label: "Unread" },
  { value: "human", label: "Human" },
  { value: "automation", label: "AI" },
];

export default function ConversationsClient({
  clientId,
  items,
  activeLeadId: initialActiveLeadId,
  threadMessages,
  team,
  currentUserId,
  inboxFilter,
}: Props) {
  const router = useRouter();

  const [listItems, setListItems] = useState(items);
  const [query, setQuery] = useState("");
  const [channelTab, setChannelTab] = useState<"all" | "whatsapp" | "instagram">("all");
  const [queueFilter, setQueueFilter] = useState<InboxQueueFilter>(inboxFilter);
  const [activeId, setActiveId] = useState<string | null>(initialActiveLeadId);
  const [threadByLead, setThreadByLead] = useState<Record<string, ThreadMessage[]>>(() =>
    initialActiveLeadId ? { [initialActiveLeadId]: threadMessages } : {}
  );
  const [loadingThread, setLoadingThread] = useState(false);
  const [deepSearchLeadIds, setDeepSearchLeadIds] = useState<Set<string> | null>(null);
  const [searchingHistory, setSearchingHistory] = useState(false);
  const [showMobileThread, setShowMobileThread] = useState<boolean>(Boolean(initialActiveLeadId));
  const [showMobileTeamPanel, setShowMobileTeamPanel] = useState(false);
  const [openedLeadIds, setOpenedLeadIds] = useState<Set<string>>(() => new Set());
  const activeIdRef = useRef<string | null>(initialActiveLeadId);
  const activeLeadUuidRef = useRef<string | null>(null);

  useEffect(() => {
    setListItems(items);
  }, [items]);

  useEffect(() => {
    setOpenedLeadIds(readOpenedLeadIds(clientId, currentUserId));
  }, [clientId, currentUserId]);

  useEffect(() => {
    if (!initialActiveLeadId) return;
    setOpenedLeadIds(markLeadChatOpened(clientId, currentUserId, initialActiveLeadId));
  }, [clientId, currentUserId, initialActiveLeadId]);

  /** Hydrate / refresh list previews from n8n `messages` (Vaani + Interakt chatbot). */
  useEffect(() => {
    if (!clientId || clientId === "demo-client") return;
    const withUuid = items.filter((i) => i.lead_uuid);
    if (!withUuid.length) return;

    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    let cancelled = false;
    void fetchLatestN8nPreviewsByLeadUuid(
      supabase,
      withUuid.map((i) => ({ uuid: i.lead_uuid!, textLeadId: i.lead_id })),
    ).then((map) => {
      if (cancelled || !map.size) return;
      setListItems((prev) =>
        prev
          .map((row) => {
            const hit = map.get(row.lead_id);
            if (!hit) return row;
            const hitTime = new Date(hit.created_at).getTime();
            const rowTime = new Date(row.created_at).getTime();
            if (row.preview?.trim() && hitTime < rowTime) return row;
            return { ...row, preview: hit.preview, created_at: hit.created_at || row.created_at };
          })
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
      );
    });

    return () => {
      cancelled = true;
    };
  }, [clientId, items]);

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
    setActiveId(initialActiveLeadId);
    setShowMobileThread(Boolean(initialActiveLeadId));
  }, [initialActiveLeadId]);

  const fetchThread = useCallback(
    async (leadId: string) => {
      if (clientId === "demo-client") return [];
      const res = await fetch(`/api/inbox/thread?leadId=${encodeURIComponent(leadId)}`, {
        credentials: "include",
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; messages?: ThreadMessage[] };
      if (!res.ok || !d.ok || !Array.isArray(d.messages)) return [];
      return d.messages;
    },
    [clientId],
  );

  useEffect(() => {
    if (!initialActiveLeadId || clientId === "demo-client") return;
    let cancelled = false;
    setLoadingThread(true);
    void fetchThread(initialActiveLeadId)
      .then((msgs) => {
        if (cancelled) return;
        setThreadByLead((prev) => {
          if (prev[initialActiveLeadId]?.length) return prev;
          return { ...prev, [initialActiveLeadId]: msgs };
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingThread(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialActiveLeadId, clientId, fetchThread]);

  useEffect(() => {
    if (!clientId || clientId === "demo-client") return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    const channel = supabase
      .channel(`inbox-list-${clientId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "conversations", filter: `client_id=eq.${clientId}` },
        (payload) => {
          const row = payload.new as {
            lead_id?: string;
            content?: string | null;
            message?: string | null;
            timestamp?: string | null;
            channel?: Channel;
            conversation_status?: string | null;
            metadata?: Record<string, unknown> | null;
            direction?: string | null;
          };
          if (!row.lead_id) return;
          const convRow: ConversationRowInput = {
            id: row.lead_id,
            content: row.content,
            message: row.message,
            timestamp: row.timestamp,
            channel: row.channel ?? "whatsapp",
            metadata: row.metadata ?? null,
            conversation_status: row.conversation_status ?? null,
            direction: row.direction ?? null,
          };
          if (isInternalInboxMarker(convRow)) return;
          const preview = inboxPreviewFromRow(convRow);
          if (!preview) return;
          const created_at = row.timestamp ?? new Date().toISOString();
          setListItems((prev) => {
            const idx = prev.findIndex((i) => i.lead_id === row.lead_id);
            if (idx === -1) {
              return [
                {
                  lead_id: row.lead_id!,
                  lead_uuid: null,
                  lead_name: null,
                  phone: null,
                  email: null,
                  channel: row.channel ?? "whatsapp",
                  preview,
                  created_at,
                  score: null,
                  mode: "ai",
                  assigned_to_user_id: null,
                  inbox_starred: false,
                  first_response_due_at: null,
                  inbox_locked_until: null,
                  inbox_locked_by: null,
                  last_customer_message_at: null,
                  last_agent_response_at: null,
                  latest_conversation_status: row.conversation_status ?? null,
                  inbox_status: null,
                },
                ...prev,
              ];
            }
            const copy = [...prev];
            copy[idx] = {
              ...copy[idx],
              preview: preview ?? copy[idx].preview,
              created_at,
              channel: row.channel ?? copy[idx].channel,
              latest_conversation_status: row.conversation_status ?? copy[idx].latest_conversation_status,
            };
            copy.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
            return copy;
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "leads", filter: `client_id=eq.${clientId}` },
        (payload) => {
          const row = payload.new as {
            lead_id?: string;
            name?: string | null;
            inbox_status?: string | null;
            assigned_to_user_id?: string | null;
            mode?: "ai" | "human";
          };
          if (!row.lead_id) return;
          setListItems((prev) =>
            prev.map((item) =>
              item.lead_id === row.lead_id
                ? {
                    ...item,
                    lead_name: row.name ?? item.lead_name,
                    inbox_starred: row.inbox_status === "pinned",
                    inbox_status: row.inbox_status ?? item.inbox_status,
                    assigned_to_user_id:
                      row.assigned_to_user_id !== undefined
                        ? row.assigned_to_user_id
                        : item.assigned_to_user_id,
                    mode: row.mode ?? item.mode,
                    latest_conversation_status:
                      row.inbox_status === "resolved"
                        ? "resolved"
                        : item.latest_conversation_status,
                  }
                : item,
            ),
          );
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        (payload) => {
          const row = payload.new as N8nMessageRow;
          const leadUuid = String(row.lead_id ?? "").trim();
          const preview = inboxPreviewText(String(row.message_body ?? ""));
          const created_at = row.created_at ?? new Date().toISOString();
          if (!leadUuid || !preview) return;

          const tm = n8nMessageToThreadMessage(row, 0);

          setListItems((prev) => {
            const idx = prev.findIndex((i) => i.lead_uuid === leadUuid);
            if (idx === -1) return prev;
            const hitTime = new Date(created_at).getTime();
            const rowTime = new Date(prev[idx].created_at).getTime();
            if (prev[idx].preview?.trim() && hitTime < rowTime) return prev;
            const copy = [...prev];
            copy[idx] = { ...copy[idx], preview, created_at };
            copy.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
            return copy;
          });

          if (activeLeadUuidRef.current !== leadUuid || !activeIdRef.current) return;
          const leadId = activeIdRef.current;
          setThreadByLead((prev) => {
            const cur = prev[leadId] ?? [];
            if (cur.some((m) => m.id === tm.id)) return prev;
            const dupe = cur.some(
              (m) =>
                m.created_at === tm.created_at &&
                m.direction === tm.direction &&
                m.message === tm.message,
            );
            if (dupe) return prev;
            return {
              ...prev,
              [leadId]: [...cur, tm].sort(
                (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
              ),
            };
          });
        },
      );

    channel.subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [clientId]);

  const refreshActiveThread = useCallback(async () => {
    if (!activeId || clientId === "demo-client") return;
    const msgs = await fetchThread(activeId);
    if (!msgs.length) return;
    setThreadByLead((prev) => ({ ...prev, [activeId]: msgs }));
  }, [activeId, clientId, fetchThread]);

  useEffect(() => {
    if (!activeId || clientId === "demo-client") return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void refreshActiveThread();
    }, 12_000);
    return () => window.clearInterval(id);
  }, [activeId, clientId, refreshActiveThread]);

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
      list = list.filter((i) => !isLatestConversationResolved(i.latest_conversation_status, i.inbox_status));
    }
    if (queueFilter === "resolved") {
      list = list.filter((i) => isLatestConversationResolved(i.latest_conversation_status, i.inbox_status));
    }
    if (queueFilter === "unread") {
      list = list.filter((i) => showInboxUnreadDot(i, openedLeadIds));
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
  }, [listItems, query, channelTab, queueFilter, currentUserId, deepSearchLeadIds, openedLeadIds]);

  const activeLead =
    listItems.find((i) => i.lead_id === activeId) ??
    (activeId
      ? {
          lead_id: activeId,
          lead_uuid: null,
          lead_name: "Lead",
          phone: null,
          email: null,
          channel: "whatsapp" as Channel,
          preview: null,
          created_at: new Date().toISOString(),
          score: null,
          mode: "ai" as const,
          assigned_to_user_id: null,
          inbox_starred: false,
          first_response_due_at: null,
          inbox_locked_until: null,
          inbox_locked_by: null,
          last_customer_message_at: null,
          last_agent_response_at: null,
          latest_conversation_status: null,
          inbox_status: null,
        }
      : null);
  const activeThread = activeId ? threadByLead[activeId] ?? [] : [];

  useEffect(() => {
    activeIdRef.current = activeId;
    activeLeadUuidRef.current = activeLead?.lead_uuid ?? null;
  }, [activeId, activeLead?.lead_uuid]);

  function navigateFilter(next: InboxQueueFilter) {
    setQueueFilter(next);
    router.replace(buildConversationsPath(activeId, next));
  }

  async function openLead(leadId: string) {
    setActiveId(leadId);
    setOpenedLeadIds(markLeadChatOpened(clientId, currentUserId, leadId));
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
      const msgs = await fetchThread(leadId);
      setThreadByLead((prev) => ({ ...prev, [leadId]: msgs }));
    } finally {
      setLoadingThread(false);
    }
  }

  function refreshLeadData() {
    router.refresh();
  }

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-[radial-gradient(circle_at_20%_0%,rgba(139,92,246,0.12),transparent_45%),radial-gradient(circle_at_80%_10%,rgba(56,189,248,0.08),transparent_35%),#050507] p-1 sm:p-4">
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-hidden sm:gap-4 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
        <aside
          className={cn(
            "flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/5 backdrop-blur-xl shadow-[0_10px_30px_rgba(0,0,0,0.35)]",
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
                Filter
              </div>
              <div className="flex flex-wrap gap-1.5">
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
                        {showInboxUnreadDot(i, openedLeadIds) ? (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-sky-500" title="New — not opened yet" aria-hidden />
                        ) : null}
                      </div>
                      <div className="whitespace-nowrap text-[11px] text-[#888]">
                        <RelativeTime at={i.created_at} />
                      </div>
                    </div>
                    <div className="mt-1 truncate text-[12px] text-[#777]">{i.preview ?? "—"}</div>
                  </button>
                ))
              )}
            </div>
          </ScrollArea>
        </aside>

        <div
          className={cn(
            "flex h-full min-h-0 min-w-0 flex-col overflow-hidden gap-2 sm:gap-4 lg:flex-row lg:gap-4",
            showMobileThread ? "flex" : "hidden lg:flex",
          )}
        >
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/5 backdrop-blur-xl shadow-[0_10px_30px_rgba(0,0,0,0.35)]">
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-2 py-1.5 lg:hidden">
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
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <ConversationThread
              clientId={clientId}
              lead={
                activeLead
                  ? {
                      lead_id: activeLead.lead_id,
                      lead_uuid: activeLead.lead_uuid ?? null,
                      lead_name: activeLead.lead_name,
                      phone: activeLead.phone,
                      email: activeLead.email,
                      channel: activeLead.channel,
                      last_customer_message_at: activeLead.last_customer_message_at,
                    }
                  : null
              }
              messages={activeThread}
              mode={activeLead?.mode ?? "ai"}
              loading={loadingThread}
              onMessageSent={(leadId, preview) => {
                setListItems((prev) =>
                  prev.map((x) =>
                    x.lead_id === leadId
                      ? { ...x, preview, created_at: new Date().toISOString() }
                      : x,
                  ),
                );
              }}
              onLeadPatched={(patch) => {
                setListItems((prev) =>
                  prev.map((x) =>
                    x.lead_id === activeLead?.lead_id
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
          </div>
          <div className="hidden min-h-0 shrink-0 lg:block lg:w-[min(100%,340px)] lg:min-h-0">
            <InboxTeamPanel
              clientId={clientId}
              leadId={activeLead?.lead_id ?? null}
              leadUuid={activeLead?.lead_uuid ?? null}
              currentUserId={currentUserId}
              team={team}
              assignedToUserId={activeLead?.assigned_to_user_id ?? null}
              inboxStarred={activeLead?.inbox_starred ?? false}
              latestConversationStatus={activeLead?.latest_conversation_status ?? null}
              firstResponseDueAt={activeLead?.first_response_due_at ?? null}
              inboxLockedUntil={activeLead?.inbox_locked_until ?? null}
              inboxLockedBy={activeLead?.inbox_locked_by ?? null}
              onLeadPatched={(patch) => {
                setListItems((prev) =>
                  prev.map((x) =>
                    x.lead_id === activeLead?.lead_id
                      ? {
                          ...x,
                          ...(patch.inbox_starred !== undefined ? { inbox_starred: patch.inbox_starred } : {}),
                          ...(patch.assigned_to_user_id !== undefined
                            ? { assigned_to_user_id: patch.assigned_to_user_id }
                            : {}),
                          ...(patch.latest_conversation_status !== undefined
                            ? { latest_conversation_status: patch.latest_conversation_status }
                            : {}),
                          ...(patch.inbox_status !== undefined ? { inbox_status: patch.inbox_status } : {}),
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
          <div className="fixed inset-x-0 bottom-0 z-50 max-h-[78dvh] rounded-t-2xl border border-white/10 bg-[#09090b]/95 p-2 pb-safe shadow-2xl backdrop-blur-xl lg:hidden">
            <div className="mx-auto mb-2 h-1 w-12 rounded-full bg-white/20" />
            <div className="max-h-[70dvh] overflow-y-auto">
              <InboxTeamPanel
                clientId={clientId}
                leadId={activeLead?.lead_id ?? null}
                leadUuid={activeLead?.lead_uuid ?? null}
                currentUserId={currentUserId}
                team={team}
                assignedToUserId={activeLead?.assigned_to_user_id ?? null}
                inboxStarred={activeLead?.inbox_starred ?? false}
                latestConversationStatus={activeLead?.latest_conversation_status ?? null}
                firstResponseDueAt={activeLead?.first_response_due_at ?? null}
                inboxLockedUntil={activeLead?.inbox_locked_until ?? null}
                inboxLockedBy={activeLead?.inbox_locked_by ?? null}
                onLeadPatched={(patch) => {
                  setListItems((prev) =>
                    prev.map((x) =>
                      x.lead_id === activeLead?.lead_id
                        ? {
                            ...x,
                            ...(patch.inbox_starred !== undefined ? { inbox_starred: patch.inbox_starred } : {}),
                            ...(patch.assigned_to_user_id !== undefined
                              ? { assigned_to_user_id: patch.assigned_to_user_id }
                              : {}),
                            ...(patch.latest_conversation_status !== undefined
                              ? { latest_conversation_status: patch.latest_conversation_status }
                              : {}),
                            ...(patch.inbox_status !== undefined ? { inbox_status: patch.inbox_status } : {}),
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
