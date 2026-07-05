"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  CheckCircle2,
  Loader2,
  MessageSquareText,
  RotateCcw,
  Sparkles,
  Star,
  UserRound,
} from "lucide-react";
import RelativeTime from "@/components/ui/relative-time";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

export type TeamMember = {
  id: string;
  full_name: string | null;
  email: string | null;
  inbox_last_seen_at?: string | null;
};

type NoteRow = {
  id: string;
  created_at: string;
  body: string;
  author_id: string;
  author_name?: string;
};

type Props = {
  clientId: string;
  leadId: string | null;
  /** `leads.id` uuid — required for inbox_notes realtime + DB writes */
  leadUuid?: string | null;
  currentUserId: string | null;
  team: TeamMember[];
  assignedToUserId: string | null;
  inboxStarred: boolean;
  latestConversationStatus: string | null;
  firstResponseDueAt: string | null;
  inboxLockedUntil: string | null;
  inboxLockedBy: string | null;
  onLeadPatched?: (patch: {
    assigned_to_user_id?: string | null;
    inbox_starred?: boolean;
    latest_conversation_status?: string;
    inbox_status?: string | null;
    inbox_locked_until?: string | null;
    inbox_locked_by?: string | null;
  }) => void;
  onLeadUpdated?: () => void;
};

const glassPanel =
  "rounded-2xl border border-white/[0.12] bg-gradient-to-b from-white/[0.09] to-white/[0.03] shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_12px_40px_rgba(0,0,0,0.45)] backdrop-blur-2xl";

const glassInset =
  "border border-white/[0.1] bg-black/25 shadow-[inset_0_2px_6px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)]";

function ActionChip({
  active,
  busy,
  disabled,
  onClick,
  children,
  className,
}: {
  active?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-medium transition-all duration-150",
        glassInset,
        "hover:border-white/20 hover:from-white/[0.06] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45",
        active && "border-amber-400/35 text-amber-100 shadow-[inset_0_1px_0_rgba(251,191,36,0.2),0_0_20px_rgba(251,191,36,0.12)]",
        className,
      )}
    >
      {busy ? <Loader2 size={13} className="animate-spin shrink-0" /> : null}
      {children}
    </button>
  );
}

export default function InboxTeamPanel({
  clientId,
  leadId,
  leadUuid,
  currentUserId,
  team,
  assignedToUserId,
  inboxStarred,
  latestConversationStatus,
  onLeadPatched,
}: Props) {
  const [onlineIds, setOnlineIds] = useState<Set<string>>(() => new Set());
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [noteDraft, setNoteDraft] = useState("");
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [noteBusy, setNoteBusy] = useState(false);
  const [starBusy, setStarBusy] = useState(false);
  const [assignBusy, setAssignBusy] = useState(false);
  const [threadStatusBusy, setThreadStatusBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [assignedOverride, setAssignedOverride] = useState<string | null | undefined>(undefined);
  const [starredOverride, setStarredOverride] = useState<boolean | undefined>(undefined);
  const [threadStatusOverride, setThreadStatusOverride] = useState<string | null | undefined>(undefined);
  const [resolvedLeadUuid, setResolvedLeadUuid] = useState<string | null>(leadUuid ?? null);

  const effectiveLeadUuid = leadUuid ?? resolvedLeadUuid;

  const localAssignedToUserId = assignedOverride !== undefined ? assignedOverride : assignedToUserId;
  const localInboxStarred = starredOverride !== undefined ? starredOverride : inboxStarred;
  const localThreadStatus = threadStatusOverride !== undefined ? threadStatusOverride : latestConversationStatus;
  const threadResolved = (localThreadStatus ?? "").toLowerCase() === "resolved";

  const teamNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of team) {
      m.set(t.id, t.full_name?.trim() || t.email?.trim() || "Team member");
    }
    return m;
  }, [team]);

  useEffect(() => {
    setAssignedOverride(undefined);
    setStarredOverride(undefined);
    setThreadStatusOverride(undefined);
    setActionError(null);
  }, [leadId]);

  useEffect(() => {
    setResolvedLeadUuid(leadUuid ?? null);
  }, [leadUuid, leadId]);

  useEffect(() => {
    const windowMs = 120_000;
    const calc = () => {
      const now = Date.now();
      const next = new Set<string>();
      for (const m of team) {
        if (!m.inbox_last_seen_at) continue;
        if (now - new Date(m.inbox_last_seen_at).getTime() < windowMs) next.add(m.id);
      }
      setOnlineIds(next);
    };
    calc();
    const id = window.setInterval(calc, 15_000);
    return () => window.clearInterval(id);
  }, [team]);

  const loadNotes = useCallback(async () => {
    if (!leadId || clientId === "demo-client") {
      setNotes([]);
      return;
    }
    setLoadingNotes(true);
    try {
      const res = await fetch(`/api/inbox/notes?lead_id=${encodeURIComponent(leadId)}`, {
        credentials: "include",
      });
      const d = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        notes?: NoteRow[];
        lead_uuid?: string;
      };
      if (res.ok && d.ok && Array.isArray(d.notes)) setNotes(d.notes);
      if (d.lead_uuid) setResolvedLeadUuid(d.lead_uuid);
    } finally {
      setLoadingNotes(false);
    }
  }, [leadId, clientId]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  useEffect(() => {
    if (!leadId || clientId === "demo-client") return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    const channel = supabase
      .channel(`inbox-panel-${clientId}-${leadId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "leads",
          filter: `client_id=eq.${clientId}`,
        },
        (payload) => {
          const row = payload.new as {
            lead_id?: string;
            assigned_to_user_id?: string | null;
            inbox_status?: string | null;
          };
          if (row.lead_id !== leadId) return;
          if ("assigned_to_user_id" in row) {
            setAssignedOverride(row.assigned_to_user_id ?? null);
            onLeadPatched?.({ assigned_to_user_id: row.assigned_to_user_id ?? null });
          }
          if ("inbox_status" in row && row.inbox_status) {
            const status = row.inbox_status;
            if (status === "pinned") {
              setStarredOverride(true);
              onLeadPatched?.({ inbox_starred: true, inbox_status: status });
            } else if (status === "resolved") {
              setThreadStatusOverride("resolved");
              onLeadPatched?.({ latest_conversation_status: "resolved", inbox_status: status });
            } else if (status === "open") {
              setStarredOverride(false);
              setThreadStatusOverride("open");
              onLeadPatched?.({
                inbox_starred: false,
                latest_conversation_status: "open",
                inbox_status: status,
              });
            }
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "conversations",
          filter: `client_id=eq.${clientId}`,
        },
        (payload) => {
          const row = payload.new as { lead_id?: string; conversation_status?: string | null };
          if (row.lead_id !== leadId) return;
          if (row.conversation_status) {
            setThreadStatusOverride(row.conversation_status);
            onLeadPatched?.({
              latest_conversation_status: row.conversation_status,
              inbox_status: row.conversation_status === "resolved" ? "resolved" : "open",
            });
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "inbox_notes",
          filter: `client_id=eq.${clientId}`,
        },
        (payload) => {
          const row = payload.new as {
            id: string;
            lead_id: string;
            created_at: string;
            body: string;
            author_user_id?: string;
          };
          if (row.lead_id !== effectiveLeadUuid) return;
          const author_id = row.author_user_id ?? "";
          setNotes((prev) => {
            if (prev.some((n) => n.id === row.id)) return prev;
            return [
              {
                id: row.id,
                created_at: row.created_at,
                body: row.body,
                author_id,
                author_name: teamNameById.get(author_id) ?? "Team member",
              },
              ...prev,
            ];
          });
        },
      );

    channel.subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [clientId, leadId, effectiveLeadUuid, onLeadPatched, teamNameById]);

  async function patchLead(patch: Record<string, unknown>) {
    if (!leadId || clientId === "demo-client") return false;
    const res = await fetch("/api/inbox/leads", {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lead_id: leadId, ...patch }),
    });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(d.message ?? "Update failed");
    }
    return true;
  }

  async function toggleStar() {
    if (!leadId || clientId === "demo-client" || starBusy) return;
    const prev = localInboxStarred;
    const next = !prev;
    setActionError(null);
    setStarredOverride(next);
    onLeadPatched?.({ inbox_starred: next });
    setStarBusy(true);
    try {
      await patchLead({ inbox_starred: next });
    } catch {
      setStarredOverride(prev);
      onLeadPatched?.({ inbox_starred: prev });
      setActionError("Could not update pin — try again.");
    } finally {
      setStarBusy(false);
    }
  }

  async function setThreadStatus(next: "open" | "resolved") {
    if (!leadId || clientId === "demo-client" || threadStatusBusy) return;
    const prevStatus = localThreadStatus;
    const nextStatus = next === "resolved" ? "resolved" : "open";
    const nextInboxStatus = next === "resolved" ? "resolved" : "open";
    setActionError(null);
    setThreadStatusOverride(nextStatus);
    onLeadPatched?.({ latest_conversation_status: nextStatus, inbox_status: nextInboxStatus });
    setThreadStatusBusy(true);
    try {
      const res = await fetch("/api/inbox/thread-status", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead_id: leadId, status: next }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !d.ok) throw new Error(d.message ?? "Resolve failed");
    } catch (e) {
      setThreadStatusOverride(prevStatus ?? null);
      onLeadPatched?.({ latest_conversation_status: prevStatus ?? "open", inbox_status: "open" });
      setActionError(e instanceof Error ? e.message : "Could not update thread status.");
    } finally {
      setThreadStatusBusy(false);
    }
  }

  async function addNote() {
    const text = noteDraft.trim();
    if (!leadId || !text || clientId === "demo-client" || noteBusy) return;
    setActionError(null);
    setNoteBusy(true);
    const optimistic: NoteRow = {
      id: `tmp-${Date.now()}`,
      created_at: new Date().toISOString(),
      body: text,
      author_id: currentUserId ?? "",
      author_name: teamNameById.get(currentUserId ?? "") ?? "You",
    };
    setNotes((prev) => [optimistic, ...prev]);
    setNoteDraft("");
    try {
      const res = await fetch("/api/inbox/notes", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead_id: leadId, body: text }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; note?: NoteRow; message?: string };
      if (!res.ok || !d.note) throw new Error(d.message ?? "Note failed");
      setNotes((prev) => [d.note!, ...prev.filter((n) => n.id !== optimistic.id)]);
    } catch (e) {
      setNotes((prev) => prev.filter((n) => n.id !== optimistic.id));
      setNoteDraft(text);
      setActionError(e instanceof Error ? e.message : "Could not save note.");
    } finally {
      setNoteBusy(false);
    }
  }

  if (!leadId) return null;

  return (
    <div className={cn("inbox-team-panel flex h-full min-h-0 flex-col overflow-hidden", glassPanel)}>
      <div className="shrink-0 border-b border-white/[0.08] px-4 py-3.5">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-violet-400/25 bg-violet-500/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
            <Sparkles className="size-4 text-violet-200" />
          </div>
          <div>
            <p className="text-[13px] font-semibold tracking-tight text-white">Internal workspace</p>
            <p className="text-[10px] text-[#8a8a8a]">Team-only · not visible to lead</p>
          </div>
        </div>
        {threadResolved ? (
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-950/40 px-2.5 py-1 text-[10px] font-medium text-emerald-200 shadow-[inset_0_1px_0_rgba(52,211,153,0.15)]">
            <CheckCircle2 className="size-3" />
            Resolved
          </div>
        ) : null}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {clientId === "demo-client" ? (
          <p className="text-[12px] text-[#777]">Sign in with a client account to use team tools.</p>
        ) : null}

        {actionError ? (
          <div className="rounded-xl border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-[11px] text-rose-100">
            {actionError}
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          <ActionChip
            active={localInboxStarred}
            busy={starBusy}
            disabled={clientId === "demo-client"}
            onClick={() => void toggleStar()}
            className={localInboxStarred ? "text-amber-100" : "text-[#d4d4d4]"}
          >
            <Star
              size={14}
              className={cn(localInboxStarred && "fill-amber-400 text-amber-400")}
            />
            {localInboxStarred ? "Pinned" : "Pin lead"}
          </ActionChip>
          <ActionChip
            busy={threadStatusBusy}
            disabled={clientId === "demo-client"}
            onClick={() => void setThreadStatus(threadResolved ? "open" : "resolved")}
            className={
              threadResolved
                ? "border-emerald-500/35 text-emerald-100 shadow-[inset_0_1px_0_rgba(52,211,153,0.15)]"
                : "text-[#d4d4d4]"
            }
          >
            {threadResolved ? <RotateCcw size={14} /> : <CheckCircle2 size={14} />}
            {threadResolved ? "Reopen" : "Resolve"}
          </ActionChip>
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#737373]">
            <UserRound className="size-3" />
            Assign to
          </label>
          <div className={cn("overflow-hidden rounded-xl", glassInset)}>
            <select
              disabled={assignBusy || clientId === "demo-client"}
              className="h-11 w-full bg-transparent px-3 text-[12px] text-white outline-none disabled:opacity-50"
              value={localAssignedToUserId ?? ""}
              onChange={(e) => {
                const v = e.target.value;
                const next = v === "" ? null : v;
                const prev = localAssignedToUserId ?? null;
                setAssignedOverride(next);
                onLeadPatched?.({ assigned_to_user_id: next });
                setAssignBusy(true);
                void patchLead({ assigned_to_user_id: next })
                  .catch(() => {
                    setAssignedOverride(prev);
                    onLeadPatched?.({ assigned_to_user_id: prev });
                    setActionError("Could not assign lead.");
                  })
                  .finally(() => setAssignBusy(false));
              }}
            >
              <option value="" className="bg-[#111]">
                Unassigned
              </option>
              {team.map((m) => (
                <option key={m.id} value={m.id} className="bg-[#111]">
                  {(onlineIds.has(m.id) ? "● " : "") +
                    (m.full_name || m.email || m.id.slice(0, 8))}
                </option>
              ))}
            </select>
          </div>
          {assignBusy ? (
            <p className="text-[10px] text-[#666]">Saving assignment…</p>
          ) : null}
        </div>

        <div className="flex min-h-0 flex-1 flex-col space-y-2 border-t border-white/[0.08] pt-4">
          <label className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#737373]">
            <MessageSquareText className="size-3" />
            Internal notes
          </label>

          <div className={cn("rounded-xl p-2", glassInset)}>
            <textarea
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Add context for your team… (not sent to lead)"
              rows={3}
              className="w-full resize-none bg-transparent px-1 py-1 text-[12px] leading-relaxed text-white placeholder:text-[#666] outline-none"
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void addNote();
                }
              }}
            />
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
              <span className="text-[10px] text-[#555]">⌘↵ to save</span>
              <button
                type="button"
                disabled={noteBusy || !noteDraft.trim() || clientId === "demo-client"}
                onClick={() => void addNote()}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11px] font-medium text-white transition-all",
                  "border border-violet-400/30 bg-gradient-to-b from-violet-500/30 to-violet-600/20",
                  "shadow-[inset_0_1px_0_rgba(255,255,255,0.15),0_4px_12px_rgba(88,28,135,0.25)]",
                  "hover:from-violet-500/40 disabled:opacity-40",
                )}
              >
                {noteBusy ? <Loader2 size={12} className="animate-spin" /> : null}
                Add note
              </button>
            </div>
          </div>

          <div className="min-h-[120px] flex-1 space-y-2 overflow-y-auto pr-0.5">
            {loadingNotes ? (
              <div className="space-y-2">
                {[1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-14 animate-pulse rounded-xl border border-white/[0.06] bg-white/[0.04]"
                  />
                ))}
              </div>
            ) : null}
            {!loadingNotes && notes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-3 py-6 text-center text-[11px] text-[#666]">
                No notes yet. Capture visit preferences, budget, or handoff context here.
              </div>
            ) : null}
            {notes.map((n) => (
              <div
                key={n.id}
                className={cn(
                  "rounded-xl border border-white/[0.08] bg-gradient-to-br from-white/[0.06] to-white/[0.02] p-3",
                  "shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-violet-200/90">
                    {n.author_name ?? teamNameById.get(n.author_id) ?? "Team member"}
                  </span>
                  <RelativeTime at={n.created_at} addSuffix className="text-[10px] text-[#666]" />
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-[12px] leading-relaxed text-[#d4d4d4]">
                  {n.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
