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
import {
  markLeadChatOpened,
  readOpenedLeadIds,
  showInboxUnreadDot,
} from "@/lib/inbox/opened-leads";
import { cn } from "@/lib/utils";
import {
  buildConversationsPath,
  leadIsInFollowUpInbox,
  syncConversationsUrl,
  type InboxQueueFilter,
} from "@/lib/conversations/inbox-filter";
import type { InboxListItem } from "@/lib/conversations/load-inbox-list";
import RelativeTime from "@/components/ui/relative-time";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { compareInboxItems, isInboxNoiseMessage } from "@/lib/inbox/inbox-surface-message";
import { fetchLatestN8nPreviewsByLeadUuid, n8nMessageToThreadMessage, type N8nMessageRow } from "@/lib/conversations/n8n-messages";
import { formatMessageBodyForDisplay, isInteraktBotEchoRow } from "@/lib/messaging/format-message-body";
import { isNearDuplicateThreadMessage } from "@/lib/conversations/n8n-messages";
import { isInternalInboxMarker, inboxPreviewFromRow, inboxPreviewText, type ConversationRowInput } from "@/lib/conversations/thread-map";

export type { InboxQueueFilter } from "@/lib/conversations/inbox-filter";
export { parseInboxFilter, buildConversationsPath } from "@/lib/conversations/inbox-filter";

type Props = {
  clientId: string;
  items: InboxListItem[];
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
  { value: "all", label: "All leads" },
  { value: "pinned", label: "Pinned" },
  { value: "follow_up", label: "Follow up" },
  { value: "site_visit", label: "Site visit" },
];

function stubInboxItem(leadId: string, overrides: Partial<InboxListItem> = {}): InboxListItem {
  const now = new Date().toISOString();
  return {
    lead_id: leadId,
    lead_uuid: null,
    lead_name: null,
    phone: null,
    email: null,
    channel: "whatsapp",
    preview: null,
    created_at: now,
    lead_created_at: now,
    score: null,
    mode: "ai",
    assigned_to_user_id: null,
    inbox_starred: false,
    first_response_due_at: null,
    inbox_locked_until: null,
    inbox_locked_by: null,
    last_customer_message_at: null,
    last_agent_response_at: null,
    latest_conversation_status: null,
    inbox_status: null,
    follow_up_step: 0,
    follow_up_paused: false,
    stage: null,
    status: null,
    has_site_visit: false,
    ...overrides,
  };
}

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
  const threadByLeadRef = useRef(threadByLead);
  const listInitializedRef = useRef(false);
  const n8nPreviewHydratedRef = useRef(false);

  threadByLeadRef.current = threadByLead;

  useEffect(() => {
    if (!listInitializedRef.current) {
      listInitializedRef.current = true;
      setListItems(items);
      return;
    }
    setListItems((prev) => {
      const prevMap = new Map(prev.map((i) => [i.lead_id, i]));
      return items
        .map((server) => {
          const local = prevMap.get(server.lead_id);
          if (!local) return server;
          const localT = new Date(local.created_at).getTime();
          const serverT = new Date(server.created_at).getTime();
          if (localT > serverT && local.preview) {
            return { ...server, preview: local.preview, created_at: local.created_at };
          }
          return {
            ...server,
            mode: local.mode ?? server.mode,
            inbox_starred: local.inbox_starred ?? server.inbox_starred,
            assigned_to_user_id: local.assigned_to_user_id ?? server.assigned_to_user_id,
          };
        })
        .sort(compareInboxItems);
    });
  }, [items]);

  useEffect(() => {
    setOpenedLeadIds(readOpenedLeadIds(clientId, currentUserId));
  }, [clientId, currentUserId]);

  useEffect(() => {
    if (!initialActiveLeadId) return;
    setOpenedLeadIds(markLeadChatOpened(clientId, currentUserId, initialActiveLeadId));
  }, [clientId, currentUserId, initialActiveLeadId]);

  /** Hydrate list previews from n8n `messages` once per session (not on every navigation). */
  useEffect(() => {
    if (n8nPreviewHydratedRef.current || !clientId || clientId === "demo-client") return;
    const withUuid = listItems.filter((i) => i.lead_uuid);
    if (!withUuid.length) return;
    n8nPreviewHydratedRef.current = true;

    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    let cancelled = false;
    void fetchLatestN8nPreviewsByLeadUuid(
      supabase,
      withUuid.map((i) => ({
        uuid: i.lead_uuid!,
        textLeadId: i.lead_id,
        leadCreatedAt: i.lead_created_at ?? i.created_at,
      })),
    ).then((map) => {
      if (cancelled || !map.size) return;
      setListItems((prev) =>
        prev
          .map((row) => {
            const hit = map.get(row.lead_id);
            if (!hit) return row;
            return {
              ...row,
              preview: hit.preview,
              created_at: hit.created_at || row.created_at,
            };
          })
          .sort(compareInboxItems),
      );
    });

    return () => {
      cancelled = true;
    };
  }, [clientId]);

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

  const loadThreadForLead = useCallback(
    async (leadId: string) => {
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

      const cached = threadByLeadRef.current[leadId];
      const hasCache = Array.isArray(cached) && cached.length > 0;
      if (!hasCache) setLoadingThread(true);
      try {
        const msgs = await fetchThread(leadId);
        setThreadByLead((prev) => ({ ...prev, [leadId]: msgs }));
      } finally {
        if (!hasCache) setLoadingThread(false);
      }
    },
    [clientId, fetchThread],
  );

  useEffect(() => {
    if (!initialActiveLeadId || clientId === "demo-client") return;
    const cached = threadByLeadRef.current[initialActiveLeadId];
    if (Array.isArray(cached) && cached.length > 0) return;
    void loadThreadForLead(initialActiveLeadId);
  }, [initialActiveLeadId, clientId, loadThreadForLead]);

  useEffect(() => {
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      const leadId = params.get("leadId");
      setActiveId(leadId);
      setShowMobileThread(Boolean(leadId));
      if (leadId) void loadThreadForLead(leadId);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [loadThreadForLead]);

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
                stubInboxItem(row.lead_id!, {
                  channel: row.channel ?? "whatsapp",
                  preview,
                  created_at,
                  latest_conversation_status: row.conversation_status ?? null,
                }),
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
            copy.sort(compareInboxItems);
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
          if (isInteraktBotEchoRow(row)) return;
          const leadUuid = String(row.lead_id ?? "").trim();
          const body = formatMessageBodyForDisplay(String(row.message_body ?? "").trim());
          if (!leadUuid || isInboxNoiseMessage(body)) return;
          const preview = inboxPreviewText(body);
          const created_at = row.created_at ?? new Date().toISOString();
          if (!preview) return;

          const tm = n8nMessageToThreadMessage(row, 0);
          if (!tm) return;

          setListItems((prev) => {
            const idx = prev.findIndex((i) => i.lead_uuid === leadUuid);
            if (idx === -1) return prev;
            const hitTime = new Date(created_at).getTime();
            const rowTime = new Date(prev[idx].created_at).getTime();
            if (prev[idx].preview?.trim() && hitTime < rowTime) return prev;
            const copy = [...prev];
            copy[idx] = { ...copy[idx], preview, created_at };
            copy.sort(compareInboxItems);
            return copy;
          });

          if (activeLeadUuidRef.current !== leadUuid || !activeIdRef.current) return;
          const leadId = activeIdRef.current;
          setThreadByLead((prev) => {
            const cur = prev[leadId] ?? [];
            if (cur.some((m) => m.id === tm.id)) return prev;
            if (cur.some((m) => isNearDuplicateThreadMessage(m, tm))) return prev;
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
    const phoneDigits = q.replace(/\D/g, "");
    let list = listItems;
    if (channelTab !== "all") list = list.filter((i) => i.channel === channelTab);
    if (queueFilter === "pinned") list = list.filter((i) => i.inbox_starred);
    if (queueFilter === "follow_up") {
      list = list.filter((i) => leadIsInFollowUpInbox(i.follow_up_step, i.follow_up_paused));
    }
    if (queueFilter === "site_visit") list = list.filter((i) => i.has_site_visit);
    if (!q.length) return list;
    return list.filter((i) => {
      const basic =
        (i.lead_name ?? "").toLowerCase().includes(q) ||
        (i.preview ?? "").toLowerCase().includes(q) ||
        (phoneDigits.length >= 3 && String(i.phone ?? "").replace(/\D/g, "").includes(phoneDigits));
      if (basic) return true;
      if (!deepSearchLeadIds) return false;
      return deepSearchLeadIds.has(i.lead_id);
    });
  }, [listItems, query, channelTab, queueFilter, deepSearchLeadIds]);

  const activeLead =
    listItems.find((i) => i.lead_id === activeId) ??
    (activeId ? stubInboxItem(activeId, { lead_name: "Lead" }) : null);
  const activeThread = activeId ? threadByLead[activeId] ?? [] : [];

  useEffect(() => {
    activeIdRef.current = activeId;
    activeLeadUuidRef.current = activeLead?.lead_uuid ?? null;
  }, [activeId, activeLead?.lead_uuid]);

  function navigateFilter(next: InboxQueueFilter) {
    const resolved = queueFilter === next && next !== "all" ? "all" : next;
    setQueueFilter(resolved);
    syncConversationsUrl(activeId, resolved);
  }

  function openLead(leadId: string) {
    if (leadId === activeId) return;
    setActiveId(leadId);
    setOpenedLeadIds(markLeadChatOpened(clientId, currentUserId, leadId));
    setShowMobileThread(true);
    setShowMobileTeamPanel(false);
    syncConversationsUrl(leadId, queueFilter);
    void loadThreadForLead(leadId);
  }

  function refreshLeadData() {
    router.refresh();
  }

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden inbox-container bg-[radial-gradient(circle_at_20%_0%,rgba(139,92,246,0.12),transparent_45%),radial-gradient(circle_at_80%_10%,rgba(56,189,248,0.08),transparent_35%),#050507] p-1 sm:p-4">
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-hidden sm:gap-4 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
        <aside
          className={cn(
            "inbox-list-panel flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/5 backdrop-blur-xl shadow-[0_10px_30px_rgba(0,0,0,0.35)]",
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
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5c5c5c]">
                  Filter
                </div>
                <div className="text-[10px] text-[#777]">
                  {filtered.length === listItems.length
                    ? `${listItems.length} leads`
                    : `${filtered.length} of ${listItems.length} leads`}
                </div>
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
                      "conversation-card w-full px-4 py-3.5 text-left transition-colors",
                      i.lead_id === activeId
                        ? "active bg-white/10 ring-1 ring-inset ring-violet-400/35"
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
          <div className="inbox-thread-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/5 backdrop-blur-xl shadow-[0_10px_30px_rgba(0,0,0,0.35)]">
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
              loading={loadingThread && activeThread.length === 0}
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
