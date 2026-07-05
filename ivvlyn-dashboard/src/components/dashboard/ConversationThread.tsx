"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, CheckCheck, Clock3, ImageIcon, Loader2, Mic, Send, Square } from "lucide-react";
import type { Channel } from "@/lib/types";
import RelativeTime from "@/components/ui/relative-time";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { rowToThreadMessage, isInternalInboxMarker, inboxPreviewText, type ConversationRowInput } from "@/lib/conversations/thread-map";
import { mergeConversationMetadata } from "@/lib/conversations/merge-metadata";
import { n8nMessageToThreadMessage, messageSenderLabel, type N8nMessageRow } from "@/lib/conversations/n8n-messages";
import { encodeMediaMessage, MEDIA_PREFIX } from "@/lib/messaging/media-message";
import {
  bubbleBgClass,
  bubbleGroupMeta,
  bubbleGroupSpacing,
  bubbleShapeClass,
  normalizeMessageWhitespace,
  WhatsAppMessageText,
} from "@/lib/messaging/whatsapp-message-text";
import { isWhatsAppSessionActive } from "@/lib/messaging/whatsapp-session-window";
import { leadInitials } from "@/lib/format/lead-initials";

export type ThreadMessage = {
  id: string;
  created_at: string;
  direction: "inbound" | "outbound";
  message: string;
  is_automated: boolean;
  /** n8n `messages.sender_type` — vaani_ai | interakt_bot | lead | agent */
  sender_type?: string | null;
  channel: Channel;
  status?: string | null;
  lifecycle_state?: string | null;
};

type Props = {
  clientId: string;
  lead: {
    lead_id: string;
    /** `leads.id` uuid — required for live `messages` subscription */
    lead_uuid?: string | null;
    lead_name: string | null;
    phone: string | null;
    email: string | null;
    channel: Channel;
    /** For WhatsApp 24h session UX */
    last_customer_message_at?: string | null;
  } | null;
  messages: ThreadMessage[];
  mode: "ai" | "human";
  loading?: boolean;
  onMessageSent?: (leadId: string, preview: string) => void;
  /** After outbound queued (text/template/retry) — e.g. refresh queue banner. */
  onMessagingActivity?: () => void;
  /** After lead fields change from this thread (e.g. mode toggle). */
  onLeadPatched?: (patch: { mode?: "ai" | "human" }) => void;
  onLeadUpdated?: () => void;
};

const TYPING_IDLE_MS = 1200;

function idempotencyKeyUiSend(clientId: string, leadId: string) {
  return `ui:${clientId}:${leadId}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
}

function idempotencyKeyRetry(clientId: string, leadId: string, conversationId: string) {
  return `retry:${clientId}:${leadId}:${conversationId}:${Date.now()}`;
}

type ParsedMessage =
  | { kind: "text"; text: string }
  | { kind: "media"; mediaType: "image" | "audio" | "video"; url: string; name: string; fallbackText: string };

type DeliveryState = "pending" | "sent" | "delivered" | "read" | "failed";

type LocalThreadMessage = ThreadMessage & {
  client_tag?: string;
  delivery_state?: DeliveryState;
  /** Merged into `payload` on enqueue / retry (e.g. WhatsApp template fields). */
  enqueue_payload?: Record<string, unknown>;
};

function mergeServerThreadMessages(
  prev: LocalThreadMessage[],
  server: ThreadMessage[],
): LocalThreadMessage[] {
  const pending = prev.filter(
    (m) =>
      m.client_tag &&
      (m.delivery_state === "pending" || m.delivery_state === "failed"),
  );
  if (!pending.length) return server as LocalThreadMessage[];
  const merged = [...server] as LocalThreadMessage[];
  for (const p of pending) {
    const matched = server.some(
      (m) =>
        m.direction === "outbound" &&
        m.message === p.message &&
        Math.abs(new Date(m.created_at).getTime() - new Date(p.created_at).getTime()) < 120_000,
    );
    if (!matched) merged.push(p);
  }
  return merged.sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );
}

type PendingAttachment = {
  kind: "image" | "audio" | "video";
  file: File;
  previewUrl: string;
};

function isReadByReply(messages: LocalThreadMessage[], message: LocalThreadMessage): boolean {
  if (message.direction !== "outbound") return false;
  const mt = new Date(message.created_at).getTime();
  if (Number.isNaN(mt)) return false;
  return messages.some((m) => {
    if (m.direction !== "inbound") return false;
    const it = new Date(m.created_at).getTime();
    return !Number.isNaN(it) && it >= mt;
  });
}

function parseMessage(message: string): ParsedMessage {
  if (!message.startsWith(MEDIA_PREFIX)) return { kind: "text", text: message };
  const raw = message.slice(MEDIA_PREFIX.length);
  try {
    const parsed = JSON.parse(raw) as { mediaType?: "image" | "audio" | "video"; url?: string; name?: string };
    if (!parsed.mediaType || !parsed.url) return { kind: "text", text: message };
    return {
      kind: "media",
      mediaType: parsed.mediaType,
      url: parsed.url,
      name: parsed.name ?? "attachment",
      fallbackText: `${parsed.mediaType.toUpperCase()} · ${parsed.name ?? "attachment"}`,
    };
  } catch {
    return { kind: "text", text: message };
  }
}

function bubbleAlign(direction: "inbound" | "outbound") {
  return direction === "inbound" ? "justify-start" : "justify-end";
}

function bubbleRowPadding(direction: "inbound" | "outbound") {
  return direction === "inbound" ? "pl-1 pr-6" : "pl-6 pr-1";
}

function formatLeadPhone(phone: string | null | undefined): string | null {
  const raw = String(phone ?? "").replace(/\D/g, "");
  if (!raw) return null;
  if (raw.length === 12 && raw.startsWith("91")) {
    return `+91 ${raw.slice(2, 7)} ${raw.slice(7)}`;
  }
  if (raw.length === 10) {
    return `+91 ${raw.slice(0, 5)} ${raw.slice(5)}`;
  }
  return raw.startsWith("+") ? raw : `+${raw}`;
}

function channelLabel(channel: Channel): string {
  if (channel === "whatsapp") return "WhatsApp";
  if (channel === "instagram") return "Instagram";
  if (channel === "facebook") return "Facebook";
  if (channel === "sms") return "SMS";
  return "Email";
}

export default function ConversationThread({
  clientId,
  lead,
  messages,
  mode,
  loading = false,
  onMessageSent,
  onMessagingActivity,
  onLeadPatched,
  onLeadUpdated,
}: Props) {
  const [localMode, setLocalMode] = useState<"ai" | "human">(mode);
  const [localMessages, setLocalMessages] = useState<LocalThreadMessage[]>(messages);
  const [draft, setDraft] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [uploadingType, setUploadingType] = useState<"image" | "audio" | "video" | null>(null);
  const [uploading, setUploading] = useState(false);
  const [attachmentSendStep, setAttachmentSendStep] = useState<"uploading" | "queueing" | null>(null);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [retryingMessageId, setRetryingMessageId] = useState<string | null>(null);
  const [isTyping, setIsTyping] = useState(false);
  const [typingSince, setTypingSince] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const prevLeadIdRef = useRef<string | null>(null);
  const prevMessageCountRef = useRef(0);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const tempIdRef = useRef(0);
  const uploadIdRef = useRef(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<BlobPart[]>([]);
  const recordStreamRef = useRef<MediaStream | null>(null);

  const prevLeadIdForMessagesRef = useRef<string | null>(null);

  useEffect(() => {
    const leadId = lead?.lead_id ?? null;
    if (leadId !== prevLeadIdForMessagesRef.current) {
      prevLeadIdForMessagesRef.current = leadId;
      setLocalMessages(messages);
      setDraft("");
      setSendError(null);
      return;
    }
    setLocalMessages((prev) => mergeServerThreadMessages(prev, messages));
  }, [messages, lead?.lead_id]);

  useEffect(() => {
    setLocalMode(mode);
  }, [mode]);

  useEffect(() => {
    if (!lead?.lead_id) return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    const channel = supabase
      .channel(`conversation-live-${lead.lead_id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "conversations", filter: `lead_id=eq.${lead.lead_id}` },
        (payload) => {
          const raw = payload.new as Record<string, unknown>;
          if (isInternalInboxMarker(raw as ConversationRowInput)) return;
          const tm = rowToThreadMessage(raw as ConversationRowInput);
          const meta = (raw.metadata as Record<string, unknown> | undefined) ?? {};
          const queued =
            String(meta.queue_status ?? "").toLowerCase() === "queued" ||
            String(meta.delivery_status ?? "").toLowerCase() === "queued" ||
            String(tm.lifecycle_state ?? "").toLowerCase() === "queued" ||
            String(tm.status ?? "").toLowerCase() === "queued";
          setLocalMessages((prev) => {
            if (prev.some((m) => m.id === tm.id)) return prev;
            const stripMatchingTemp = prev.filter(
              (m) =>
                !(
                  m.client_tag &&
                  tm.direction === "outbound" &&
                  m.direction === "outbound" &&
                  m.message === tm.message &&
                  m.delivery_state === "pending"
                )
            );
            if (tm.direction === "outbound") {
              const pendingIdx = stripMatchingTemp.findIndex(
                (m) => m.direction === "outbound" && m.delivery_state === "pending" && m.message === tm.message
              );
              if (pendingIdx !== -1) {
                const copy = [...stripMatchingTemp];
                copy[pendingIdx] = {
                  ...tm,
                  delivery_state: queued ? "pending" : "sent",
                };
                return copy;
              }
            }
            return [
              ...stripMatchingTemp,
              {
                ...tm,
                delivery_state: tm.direction === "outbound" ? (queued ? "pending" : "sent") : undefined,
              },
            ];
          });
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "conversations", filter: `lead_id=eq.${lead.lead_id}` },
        (payload) => {
          const tm = rowToThreadMessage(payload.new as ConversationRowInput);
          setLocalMessages((prev) =>
            prev.map((m) => {
              if (m.id !== tm.id) return m;
              const lc = String(tm.lifecycle_state ?? tm.status ?? "").toLowerCase();
              const nextDelivery =
                tm.direction === "outbound"
                  ? lc === "failed"
                    ? "failed"
                    : lc === "read"
                      ? "read"
                      : lc === "delivered"
                        ? "delivered"
                        : lc === "sent"
                          ? "sent"
                      : lc === "queued"
                        ? "pending"
                        : m.delivery_state
                  : m.delivery_state;
              return { ...m, ...tm, delivery_state: nextDelivery };
            })
          );
        }
      );

    const leadUuid = lead.lead_uuid?.trim();
    if (leadUuid) {
      const appendMessageRow = (row: N8nMessageRow) => {
        const tm = n8nMessageToThreadMessage(row, 0);
        if (!tm) return;
        setLocalMessages((prev) => {
          if (prev.some((m) => m.id === tm.id)) return prev;
          const dupe = prev.some(
            (m) =>
              m.created_at === tm.created_at &&
              m.direction === tm.direction &&
              m.message === tm.message
          );
          if (dupe) return prev;
          return [...prev, tm].sort(
            (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
          );
        });
        const preview = inboxPreviewText(String(row.message_body ?? ""));
        if (preview && lead?.lead_id) {
          onMessageSent?.(lead.lead_id, preview);
        }
      };

      channel
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "messages", filter: `lead_id=eq.${leadUuid}` },
          (payload) => {
            appendMessageRow(payload.new as N8nMessageRow);
          }
        )
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "messages", filter: `lead_id=eq.${leadUuid}` },
          (payload) => {
            appendMessageRow(payload.new as N8nMessageRow);
          }
        );
    }

    channel.subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [lead?.lead_id, lead?.lead_uuid]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const leadId = lead?.lead_id ?? null;
    const leadChanged = leadId !== prevLeadIdRef.current;
    if (leadChanged) {
      prevLeadIdRef.current = leadId;
      prevMessageCountRef.current = 0;
      isNearBottomRef.current = true;
    }

    const prevCount = prevMessageCountRef.current;
    const count = localMessages.length;
    const grew = count > prevCount;
    prevMessageCountRef.current = count;

    const last = localMessages[count - 1];
    const userJustSent =
      grew &&
      last?.direction === "outbound" &&
      Boolean(last.client_tag || last.delivery_state === "pending");

    if (leadChanged || isNearBottomRef.current || userJustSent) {
      requestAnimationFrame(() => {
        const node = scrollRef.current;
        if (!node) return;
        node.scrollTop = node.scrollHeight;
        isNearBottomRef.current = true;
      });
    }
  }, [localMessages, lead?.lead_id]);

  function handleThreadScroll() {
    const el = scrollRef.current;
    if (!el) return;
    isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  const whatsappSessionClosed =
    lead?.channel === "whatsapp" &&
    !isWhatsAppSessionActive(lead.last_customer_message_at ?? null);

  const sessionClosedHuman = whatsappSessionClosed && localMode === "human";

  const canSend = useMemo(
    () =>
      draft.trim().length > 0 &&
      !sending &&
      !uploading &&
      !!lead?.lead_id &&
      !whatsappSessionClosed,
    [draft, sending, uploading, lead?.lead_id, whatsappSessionClosed],
  );

  async function ensureHumanModeForSend() {
    if (!lead?.lead_id || localMode === "human" || clientId === "demo-client") return;
    setLocalMode("human");
    onLeadPatched?.({ mode: "human" });
    await fetch("/api/inbox/leads", {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lead_id: lead.lead_id, mode: "human" }),
    }).catch(() => null);
  }

  function setTypingWithDebounce(nextValue: string) {
    setDraft(nextValue);
    const hasText = nextValue.trim().length > 0;
    if (!hasText) {
      setIsTyping(false);
      setTypingSince(null);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      return;
    }
    if (!isTyping) {
      setIsTyping(true);
      setTypingSince(Date.now());
    }
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      setIsTyping(false);
      setTypingSince(null);
    }, TYPING_IDLE_MS);
  }

  useEffect(() => {
    const timers = statusTimersRef.current;
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      Object.values(timers).forEach((t) => clearTimeout(t));
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      if (recordStreamRef.current) {
        recordStreamRef.current.getTracks().forEach((t) => t.stop());
        recordStreamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (pendingAttachment?.previewUrl) URL.revokeObjectURL(pendingAttachment.previewUrl);
    };
  }, [pendingAttachment]);

  function addPendingOutgoingMessage(message: string, enqueuePayload?: Record<string, unknown>) {
    tempIdRef.current += 1;
    const tag = `tmp-${lead?.lead_id ?? "lead"}-${tempIdRef.current}`;
    const temp: LocalThreadMessage = {
      id: tag,
      client_tag: tag,
      created_at: new Date().toISOString(),
      direction: "outbound",
      message,
      is_automated: localMode === "ai",
      channel: lead?.channel ?? "whatsapp",
      status: "sent",
      delivery_state: "pending",
      ...(enqueuePayload ? { enqueue_payload: enqueuePayload } : {}),
    };
    setLocalMessages((prev) => [...prev, temp]);
    return tag;
  }

  function markPendingAsFailed(tag: string) {
    setLocalMessages((prev) => prev.map((m) => (m.client_tag === tag ? { ...m, delivery_state: "failed" } : m)));
  }

  function markPendingAsSent(tag: string) {
    setLocalMessages((prev) => prev.map((m) => (m.client_tag === tag ? { ...m, delivery_state: "sent" } : m)));
  }

  function isMediaMessage(message: LocalThreadMessage): boolean {
    if (message.message.startsWith(MEDIA_PREFIX)) return true;
    const payload = message.enqueue_payload;
    if (!payload || typeof payload !== "object") return false;
    return String((payload as Record<string, unknown>).whatsapp_kind ?? "").toLowerCase() === "media";
  }

  async function sendMessage(text: string) {
    if (!lead?.lead_id) return;
    const clean = text.trim();
    if (!clean.length) return;
    if (whatsappSessionClosed) {
      setSendError(
        "WhatsApp 24h window closed — wait for the lead to reply, or send an approved template.",
      );
      return;
    }
    const useQueue = clientId !== "demo-client";
    const tag = addPendingOutgoingMessage(clean);
    setSending(true);
    setSendError(null);

    if (useQueue) {
      await ensureHumanModeForSend();
      const idemKey = idempotencyKeyUiSend(clientId, lead.lead_id);
      const res = await fetch("/api/messaging/outbound/enqueue", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idemKey },
        body: JSON.stringify({
          lead_id: lead.lead_id,
          message: clean,
          is_automated: false,
          channel: lead.channel,
          priority: 20,
          dispatch_now: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        conversation_id?: string;
        message?: string;
        code?: string;
      };
      if (res.ok && data.ok) {
        setDraft("");
        if (data.conversation_id) {
          setLocalMessages((prev) =>
            prev.map((m) =>
              m.client_tag === tag
                ? {
                    ...m,
                    id: data.conversation_id!,
                    status: "queued",
                    lifecycle_state: "queued",
                    delivery_state: "pending",
                  }
                : m,
            ),
          );
        } else {
          markPendingAsSent(tag);
        }
        if (lead?.lead_id) onMessageSent?.(lead.lead_id, clean);
        onMessagingActivity?.();
      } else {
        markPendingAsFailed(tag);
        if (data.message) setSendError(data.message);
      }
      setSending(false);
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      markPendingAsFailed(tag);
      setSending(false);
      return;
    }
    const now = new Date().toISOString();
    const { error } = await supabase.from("conversations").insert({
      client_id: clientId,
      lead_id: lead.lead_id,
      channel: lead.channel,
      direction: "outbound",
      sender: localMode === "ai" ? "system" : "agent",
      content: clean,
      timestamp: now,
      last_message_at: now,
      updated_at: now,
      metadata: { is_automated: localMode === "ai", delivery_status: "sent" },
    });
    if (!error) {
      setDraft("");
      markPendingAsSent(tag);
      queueAutoProgress(tag);
      if (lead?.lead_id) onMessageSent?.(lead.lead_id, clean);
    } else {
      markPendingAsFailed(tag);
    }
    setSending(false);
  }

  async function retryMessage(localId: string) {
    const target = localMessages.find((m) => m.id === localId);
    if (!target || !lead?.lead_id) return;
    setRetryingMessageId(localId);
    setLocalMessages((prev) => prev.map((m) => (m.id === localId ? { ...m, delivery_state: "pending" } : m)));

    if (clientId !== "demo-client") {
      const idemKey = idempotencyKeyRetry(clientId, lead.lead_id, localId);
      const retryBody: Record<string, unknown> = {
        lead_id: lead.lead_id,
        message: target.message,
        is_automated: localMode === "ai",
        channel: lead.channel,
        priority: 30,
        dispatch_now: true,
      };
      if (target.enqueue_payload && typeof target.enqueue_payload === "object") {
        retryBody.payload = target.enqueue_payload;
      }
      const res = await fetch("/api/messaging/outbound/enqueue", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idemKey },
        body: JSON.stringify(retryBody),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        conversation_id?: string;
        message?: string;
      };
      if (res.ok && data.ok && data.conversation_id) {
        setLocalMessages((prev) =>
          prev.map((m) =>
            m.id === localId
              ? {
                  ...m,
                  id: data.conversation_id!,
                  status: "queued",
                  lifecycle_state: "queued",
                  delivery_state: "pending",
                }
              : m
          )
        );
        setSendError(null);
        onMessagingActivity?.();
      } else {
        setLocalMessages((prev) => prev.map((m) => (m.id === localId ? { ...m, delivery_state: "failed" } : m)));
        if (data.message) setSendError(data.message);
      }
      setRetryingMessageId(null);
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    const now = new Date().toISOString();
    const { error } = await supabase.from("conversations").insert({
      client_id: clientId,
      lead_id: lead.lead_id,
      channel: lead.channel,
      direction: "outbound",
      sender: localMode === "ai" ? "system" : "agent",
      content: target.message,
      timestamp: now,
      last_message_at: now,
      updated_at: now,
      metadata: { is_automated: localMode === "ai", delivery_status: "sent" },
    });
    setLocalMessages((prev) =>
      prev.map((m) =>
        m.id === localId
          ? {
              ...m,
              delivery_state: error ? "failed" : "sent",
            }
          : m
      )
    );
    if (!error) queueAutoProgress(localId);
    setRetryingMessageId(null);
  }

  async function toggleMode() {
    if (!lead?.lead_id) return;
    const next: "ai" | "human" = localMode === "ai" ? "human" : "ai";
    if (clientId === "demo-client") {
      setLocalMode(next);
      onLeadPatched?.({ mode: next });
      return;
    }
    const prev = localMode;
    setLocalMode(next);
    onLeadPatched?.({ mode: next });
    const res = await fetch("/api/inbox/leads", {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lead_id: lead.lead_id, mode: next }),
    });
    if (!res.ok) {
      setLocalMode(prev);
      onLeadPatched?.({ mode: prev });
      return;
    }
    onLeadUpdated?.();
  }

  function receiptLabel(message: LocalThreadMessage, readByReply: boolean) {
    if (readByReply) return "Read";
    if (message.delivery_state === "pending") {
      const st = (message.status ?? message.lifecycle_state ?? "").toLowerCase();
      if (st === "queued") return "Queued…";
      return "Sending…";
    }
    if (message.delivery_state === "failed") return "Failed";
    const status = (message.lifecycle_state ?? message.status ?? "sent").toLowerCase();
    if (status === "read") return "Read";
    if (status === "delivered") return "Delivered";
    if (status === "queued") return "Queued…";
    return "Sent";
  }

  function receiptIcon(message: LocalThreadMessage, readByReply: boolean) {
    if (readByReply) {
      return <CheckCheck size={12} className="text-sky-300" aria-label="Read" />;
    }
    const status = (message.lifecycle_state ?? message.status ?? "").toLowerCase();
    if (message.delivery_state === "failed") {
      return <AlertCircle size={12} className="text-red-300" aria-label="Failed" />;
    }
    if (message.delivery_state === "pending" || status === "queued") {
      return <Clock3 size={12} className="text-[#9bc4a8]" aria-label="Queued or sending" />;
    }
    if (status === "read" || message.delivery_state === "read") {
      return <CheckCheck size={12} className="text-sky-300" aria-label="Read" />;
    }
    if (status === "delivered" || message.delivery_state === "delivered") {
      return <CheckCheck size={12} className="text-[#9bc4a8]" aria-label="Delivered" />;
    }
    return <Check size={12} className="text-[#9bc4a8]" aria-label="Sent" />;
  }

  async function updateStatus(messageId: string, nextStatus: "sent" | "delivered" | "read") {
    if (clientId === "demo-client") {
      setLocalMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, status: nextStatus, lifecycle_state: nextStatus, delivery_state: "sent" } : m
        )
      );
      return;
    }
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    await mergeConversationMetadata(supabase, messageId, { delivery_status: nextStatus });
    setLocalMessages((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, lifecycle_state: nextStatus, status: nextStatus, delivery_state: "sent" } : m
      )
    );
  }

  function queueAutoProgress(messageId: string) {
    const deliveredTimer = setTimeout(() => {
      void updateStatus(messageId, "delivered");
    }, 1800);
    const readTimer = setTimeout(() => {
      void updateStatus(messageId, "read");
    }, 5200);
    statusTimersRef.current[`${messageId}-delivered`] = deliveredTimer;
    statusTimersRef.current[`${messageId}-read`] = readTimer;
  }

  async function uploadMedia(file: File, kind: "image" | "audio" | "video") {
    if (!lead?.lead_id) return null;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return null;
    const ext = file.name.includes(".") ? file.name.split(".").pop() : kind;
    const safeExt = (ext || kind).replace(/[^a-zA-Z0-9]/g, "");
    uploadIdRef.current += 1;
    const path = `client-${clientId}/lead-${lead.lead_id}/upload-${uploadIdRef.current}.${safeExt}`;
    const { error: uploadErr } = await supabase.storage.from("conversation-media").upload(path, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type || undefined,
    });
    if (uploadErr) return null;
    const { data: signed, error: signErr } = await supabase.storage.from("conversation-media").createSignedUrl(path, 60 * 60 * 24 * 7);
    if (!signErr && signed?.signedUrl) return signed.signedUrl;
    const { data } = supabase.storage.from("conversation-media").getPublicUrl(path);
    return data.publicUrl || null;
  }

  function queueAttachment(file: File, kind: "image" | "audio" | "video") {
    if (pendingAttachment?.previewUrl) URL.revokeObjectURL(pendingAttachment.previewUrl);
    const previewUrl = URL.createObjectURL(file);
    setPendingAttachment({ kind, file, previewUrl });
    setAudioError(null);
  }

  async function sendPendingAttachment() {
    if (!lead?.lead_id || !pendingAttachment) return;
    const { file, kind, previewUrl } = pendingAttachment;
    setUploading(true);
    setAttachmentSendStep("uploading");
    const publicUrl = await uploadMedia(file, kind);
    if (!publicUrl) {
      setSendError("Media upload failed. Please try again.");
      setUploading(false);
      setAttachmentSendStep(null);
      return;
    }
    setAttachmentSendStep("queueing");
    const encoded = encodeMediaMessage({ mediaType: kind, url: publicUrl, name: file.name });
    if (clientId !== "demo-client") {
      await ensureHumanModeForSend();
      const tag = addPendingOutgoingMessage(encoded, {
        whatsapp_kind: "media",
        media_type: kind,
        media_url: publicUrl,
        media_caption: kind === "audio" ? "" : file.name,
      });
      const idemKey = idempotencyKeyUiSend(clientId, lead.lead_id);
      const res = await fetch("/api/messaging/outbound/enqueue", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idemKey },
        body: JSON.stringify({
          lead_id: lead.lead_id,
          message: encoded,
          payload: {
            whatsapp_kind: "media",
            media_type: kind,
            media_url: publicUrl,
            media_caption: kind === "audio" ? "" : file.name,
          },
          is_automated: false,
          channel: lead.channel,
          priority: 20,
          dispatch_now: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; conversation_id?: string; message?: string };
      if (res.ok && data.ok && data.conversation_id) {
        setLocalMessages((prev) =>
          prev.map((m) =>
            m.client_tag === tag
              ? {
                  ...m,
                  id: data.conversation_id!,
                  status: "queued",
                  lifecycle_state: "queued",
                  delivery_state: "pending",
                }
              : m
          )
        );
        onMessagingActivity?.();
      } else {
        markPendingAsFailed(tag);
        if (data.message) setSendError(data.message);
        setUploading(false);
        setAttachmentSendStep(null);
        return;
      }
    } else {
      await sendMessage(encoded);
    }
    if (lead?.lead_id) onMessageSent?.(lead.lead_id, `${kind.toUpperCase()} · ${file.name}`);
    URL.revokeObjectURL(previewUrl);
    setPendingAttachment(null);
    setUploading(false);
    setAttachmentSendStep(null);
  }

  function cancelPendingAttachment() {
    if (!pendingAttachment) return;
    URL.revokeObjectURL(pendingAttachment.previewUrl);
    setPendingAttachment(null);
    setAttachmentSendStep(null);
  }

  function openPicker(kind: "image" | "audio" | "video") {
    setUploadingType(kind);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
      fileInputRef.current.click();
    }
  }

  function openMediaPicker() {
    setUploadingType(null);
    if (mediaInputRef.current) {
      mediaInputRef.current.value = "";
      mediaInputRef.current.click();
    }
  }

  async function toggleMicRecording() {
    if (recordingAudio) {
      try {
        recorderRef.current?.stop();
      } catch {
        /* noop */
      }
      return;
    }

    setAudioError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      recorderRef.current = recorder;
      recordChunksRef.current = [];
      recorder.ondataavailable = (e: BlobEvent) => {
        if (e.data.size > 0) recordChunksRef.current.push(e.data);
      };
      recorder.onerror = () => {
        setAudioError("Microphone recording failed.");
      };
      recorder.onstop = async () => {
        setRecordingAudio(false);
        const chunks = [...recordChunksRef.current];
        recordChunksRef.current = [];
        if (recordStreamRef.current) {
          recordStreamRef.current.getTracks().forEach((t) => t.stop());
          recordStreamRef.current = null;
        }
        if (chunks.length === 0) return;
        const blob = new Blob(chunks, { type: mime });
        const ext = mime.includes("ogg") ? "ogg" : "webm";
        const file = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: mime });
        queueAttachment(file, "audio");
      };
      recorder.start();
      setRecordingAudio(true);
    } catch {
      setAudioError("Microphone permission denied or unavailable.");
      setRecordingAudio(false);
    }
  }

  const displayPhone = formatLeadPhone(lead?.phone);

  return (
    <div className="inbox-thread-panel flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="shrink-0 border-b border-white/10 bg-white/[0.03] px-4 py-3">
        {lead?.lead_id ? (
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-violet-500/15 text-[14px] font-semibold text-violet-100 ring-1 ring-violet-400/25">
              {leadInitials(lead.lead_name)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-[15px] font-medium text-white">{lead.lead_name ?? "Lead"}</h2>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${
                    localMode === "human"
                      ? "bg-sky-500/15 text-sky-200 ring-1 ring-sky-400/25"
                      : "bg-violet-500/15 text-violet-200 ring-1 ring-violet-400/25"
                  }`}
                >
                  {localMode === "human" ? "Human" : "Vaani AI"}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#888]">
                {displayPhone ? <span>{displayPhone}</span> : null}
                {displayPhone ? <span className="text-[#555]">·</span> : null}
                <span>{channelLabel(lead.channel)}</span>
                {isTyping && typingSince ? (
                  <>
                    <span className="text-[#555]">·</span>
                    <span className="text-violet-300/90">typing…</span>
                  </>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <div className="py-1 text-[13px] text-[#777]">Select a conversation from the list</div>
        )}

        {sessionClosedHuman ? (
          <div className="mt-3 rounded-lg border border-amber-700/40 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-100/95">
            WhatsApp 24h window closed — free-form messages may not deliver until the lead replies again.
          </div>
        ) : null}
      </div>

      <div
        ref={scrollRef}
        onScroll={handleThreadScroll}
        className="min-h-0 flex-1 space-y-0 overflow-y-auto overflow-x-hidden px-2 py-3"
      >
        {loading ? (
          <div className="rounded-xl border border-white/10 bg-white/5 p-8 text-center text-[13px] text-[#bbb] backdrop-blur-sm">
            Loading conversation…
          </div>
        ) : localMessages.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 bg-white/5 p-8 text-center text-[13px] text-[#8d8d8d] backdrop-blur-sm">
            {lead?.lead_id
              ? "No messages in this thread yet. They will appear when WhatsApp or automation logs activity."
              : "Select a conversation to view messages."}
          </div>
        ) : (
          localMessages.map((m, index) => {
            const align = bubbleAlign(m.direction);
            const readByReply = isReadByReply(localMessages, m);
            const group = bubbleGroupMeta(localMessages, index);
            const spacing = bubbleGroupSpacing(localMessages, index);
            const shape = bubbleShapeClass(m.direction, group);
            const bg = bubbleBgClass(m.direction);
            const showMeta = group.isLast;
            const senderLabel = messageSenderLabel(m.sender_type, m.direction);
            return (
              <div key={m.id} className={`flex ${align} ${bubbleRowPadding(m.direction)} ${spacing}`}>
                <div className={`relative max-w-[min(420px,88%)] px-2.5 py-1.5 shadow-sm ${shape} ${bg}`}>
                  {senderLabel ? (
                    <div className="mb-0.5 text-[10px] font-medium uppercase tracking-wide text-emerald-100/75">
                      {senderLabel}
                    </div>
                  ) : null}
                  {(() => {
                    const parsed = parseMessage(m.message);
                    if (parsed.kind === "text") {
                      const body = normalizeMessageWhitespace(parsed.text);
                      return (
                        <div className="text-[14px] leading-[1.4] text-[#ececec]">
                          <WhatsAppMessageText text={body} direction={m.direction} />
                        </div>
                      );
                    }
                    return (
                      <div className="space-y-2">
                        <div className="text-[13px] text-[#e9edef]/90">{parsed.fallbackText}</div>
                        {parsed.mediaType === "image" ? (
                          <a href={parsed.url} target="_blank" rel="noreferrer" className="block">
                            <img src={parsed.url} alt={parsed.name} className="max-h-[220px] w-auto rounded-md" />
                          </a>
                        ) : null}
                        {parsed.mediaType === "audio" ? (
                          <audio controls className="w-[260px] max-w-full">
                            <source src={parsed.url} />
                          </audio>
                        ) : null}
                        {parsed.mediaType === "video" ? (
                          <video controls className="max-h-[220px] w-auto max-w-full rounded-md">
                            <source src={parsed.url} />
                          </video>
                        ) : null}
                      </div>
                    );
                  })()}
                  {showMeta ? (
                    <div
                      className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] leading-none ${
                        m.direction === "inbound" ? "text-[#777]" : "text-emerald-200/70"
                      }`}
                    >
                      <RelativeTime at={m.created_at} />
                      {m.direction === "outbound" && m.delivery_state ? (
                        <span className="inline-flex items-center gap-0.5">
                          {receiptIcon(m, readByReply)}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  {m.direction === "outbound" && m.delivery_state === "failed" ? (
                    <button
                      type="button"
                      onClick={() => void retryMessage(m.id)}
                      disabled={retryingMessageId === m.id}
                      className="mt-2 rounded-md border border-[#39444d] px-2 py-1 text-[11px] text-[#d6e2ea] hover:border-[#6a7987]"
                    >
                      {retryingMessageId === m.id ? (
                        <span className="inline-flex items-center gap-1">
                          <Loader2 size={11} className="animate-spin" />
                          Retrying...
                        </span>
                      ) : isMediaMessage(m) ? (
                        "Retry media"
                      ) : (
                        "Retry"
                      )}
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>

        <div className="shrink-0 space-y-3 border-t border-white/10 bg-white/[0.03] px-3 py-3 sm:px-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <div className="text-[12px] text-[#888]">
              {localMode === "ai" ? "Vaani is replying automatically" : "You’re in manual mode"}
            </div>
            <button
              type="button"
              onClick={toggleMode}
              className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-[12px] text-[#E5E5E5] hover:border-white/25 sm:w-auto sm:py-1.5"
            >
            {localMode === "ai" ? "Take over manually" : "Hand back to AI"}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={openMediaPicker} className="rounded-md border border-white/15 bg-white/5 p-2 text-[#c9c9c9] hover:border-white/25" title="Send image or video">
            <ImageIcon size={15} />
          </button>
          <button
            type="button"
            onClick={() => void toggleMicRecording()}
            className={`rounded-md border p-2 text-[#c9c9c9] ${
              recordingAudio
                ? "border-red-400/50 bg-red-500/20 text-red-100"
                : "border-white/15 bg-white/5 hover:border-white/25"
            }`}
            title={recordingAudio ? "Stop and send voice note" : "Record voice note"}
          >
            {recordingAudio ? <Square size={15} /> : <Mic size={15} />}
          </button>
          <button type="button" onClick={() => openPicker("audio")} className="hidden">
            <Mic size={15} />
          </button>
          <input
            ref={mediaInputRef}
            type="file"
            className="hidden"
            accept="image/*,video/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const kind = f.type.startsWith("video/") ? "video" : "image";
              queueAttachment(f, kind);
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept={uploadingType === "image" ? "image/*" : uploadingType === "audio" ? "audio/*" : "video/*"}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f || !uploadingType) return;
              queueAttachment(f, uploadingType);
            }}
          />
          <input
            value={draft}
            onChange={(e) => setTypingWithDebounce(e.target.value)}
            placeholder={
              whatsappSessionClosed
                ? "Session closed — wait for lead reply"
                : uploading
                  ? "Uploading media..."
                  : "Type a message..."
            }
            disabled={whatsappSessionClosed}
            className="h-11 flex-1 rounded-lg border border-white/15 bg-white/5 px-3 text-[13px] text-white outline-none placeholder:text-[#888] disabled:cursor-not-allowed disabled:opacity-50"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (canSend) void sendMessage(draft);
              }
            }}
          />
          <button
            type="button"
            disabled={!canSend}
            onClick={() => void sendMessage(draft)}
            className="inline-flex h-11 items-center rounded-lg border border-emerald-300/30 bg-emerald-500/15 px-3 text-white disabled:opacity-50"
          >
            <Send size={14} />
          </button>
        </div>
        {pendingAttachment ? (
          <div className="rounded-lg border border-white/15 bg-white/5 p-3">
            <div className="mb-2 text-[11px] text-[#cfcfcf]">
              Attachment preview: <span className="font-medium">{pendingAttachment.file.name}</span>
            </div>
            {pendingAttachment.kind === "image" ? (
              <img
                src={pendingAttachment.previewUrl}
                alt={pendingAttachment.file.name}
                className="max-h-[220px] rounded-md border border-white/10"
              />
            ) : null}
            {pendingAttachment.kind === "video" ? (
              <video controls className="max-h-[220px] rounded-md border border-white/10">
                <source src={pendingAttachment.previewUrl} />
              </video>
            ) : null}
            {pendingAttachment.kind === "audio" ? (
              <audio controls className="w-full">
                <source src={pendingAttachment.previewUrl} />
              </audio>
            ) : null}
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void sendPendingAttachment()}
                disabled={uploading}
                className="rounded-md border border-emerald-300/30 bg-emerald-500/15 px-3 py-2 text-[12px] text-white disabled:opacity-40"
              >
                {uploading ? "Sending..." : "Send"}
              </button>
              <button
                type="button"
                onClick={cancelPendingAttachment}
                disabled={uploading}
                className="rounded-md border border-white/15 bg-white/5 px-3 py-2 text-[12px] text-white disabled:opacity-40"
              >
                Cancel
              </button>
            </div>
            {uploading ? (
              <div className="mt-2 inline-flex items-center gap-1 text-[11px] text-[#b8d4c4]">
                <Loader2 size={12} className="animate-spin" />
                {attachmentSendStep === "uploading"
                  ? "Uploading attachment..."
                  : attachmentSendStep === "queueing"
                    ? "Preparing WhatsApp send..."
                    : "Sending..."}
              </div>
            ) : null}
          </div>
        ) : null}
        {recordingAudio ? <div className="text-[11px] text-red-200/90">Recording... click stop to send.</div> : null}
        {audioError ? <div className="text-[12px] text-red-400">{audioError}</div> : null}
        {sendError ? <div className="text-[12px] text-red-400">{sendError}</div> : null}
      </div>

    </div>
  );
}

