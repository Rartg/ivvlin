"use client";

import { formatDistanceToNow } from "date-fns";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, RefreshCw, Zap } from "lucide-react";
import type { CrmSyncState } from "@/lib/dashboard/crm-sync";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

type Props = {
  clientId: string;
  initialState?: CrmSyncState;
};

const EMPTY_STATE: CrmSyncState = {
  successRate: 100,
  total30d: 0,
  ok30d: 0,
  zohoLinkedLeads: 0,
  recent: [],
  recentLeads: [],
};

function okStatus(s: string | null) {
  const x = String(s ?? "").toLowerCase();
  return x === "success" || x === "ok" || x === "completed";
}

function formatLeadLabel(name: string | null, leadId: string) {
  const cleanName = String(name ?? "").trim();
  return cleanName ? `${cleanName} · ${leadId}` : leadId;
}

export default function CrmSyncClient({ clientId, initialState }: Props) {
  const [state, setState] = useState(initialState ?? EMPTY_STATE);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(() => new Date());
  const refreshTimerRef = useRef<number | null>(null);

  const { successRate, total30d, ok30d, zohoLinkedLeads, recent, recentLeads } = state;
  const live = successRate >= 95 || total30d === 0;
  const latestSyncAt = useMemo(() => {
    const candidates = [
      ...recent.map((r) => r.created_at),
      ...recentLeads.map((r) => r.created_at),
    ].filter(Boolean);
    if (!candidates.length) return null;
    return candidates.sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0];
  }, [recent, recentLeads]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/dashboard/crm-sync", { cache: "no-store" });
      const data = (await res.json()) as ({ ok: true } & CrmSyncState) | { ok: false; message?: string };
      if (data.ok) {
        const next = {
          successRate: data.successRate,
          total30d: data.total30d,
          ok30d: data.ok30d,
          zohoLinkedLeads: data.zohoLinkedLeads,
          recent: data.recent,
          recentLeads: data.recentLeads,
        };
        setState(next);
        setLastUpdatedAt(new Date());
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = window.setTimeout(() => {
      void refresh();
    }, 700);
  }, [refresh]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void refresh();
    }, 8000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  useEffect(() => {
    if (!clientId) return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    const channel = supabase
      .channel(`crm-sync-${clientId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "leads",
          filter: `client_id=eq.${clientId}`,
        },
        scheduleRefresh,
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "leads",
          filter: `client_id=eq.${clientId}`,
        },
        scheduleRefresh,
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "sync_logs",
        },
        scheduleRefresh,
      );

    channel.subscribe();
    return () => {
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [clientId, scheduleRefresh]);

  return (
    <div className="space-y-6 sm:space-y-10">
      <div className="relative overflow-hidden rounded-3xl border border-violet-500/20 bg-gradient-to-br from-violet-950/40 via-[#0a0a0a] to-[#050508] p-4 sm:p-8 md:p-10">
        <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-violet-500/20 blur-3xl" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/10 px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-violet-200">
              <Zap className="size-3.5" />
              Zoho · Live bridge
            </div>
            <h2 className="mt-4 text-[22px] font-semibold tracking-tight text-white sm:text-[28px] md:text-[34px]">
              {live ? "100% synced & live" : `${successRate}% healthy syncs`}
            </h2>
            <p className="mt-3 max-w-xl text-[14px] leading-relaxed text-[#a3a3a3]">
              Every lead touch is journaled here. {ok30d} of {total30d} CRM events in the last 30 days completed
              cleanly. {zohoLinkedLeads} leads carry a Zoho id on file.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <div className="rounded-2xl border border-white/[0.08] bg-black/40 px-4 py-3 sm:px-5 sm:py-4 backdrop-blur-sm">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525252]">30d events</p>
              <p className="mt-1 text-[26px] font-light tabular-nums text-white">{total30d}</p>
            </div>
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-950/20 px-4 py-3 sm:px-5 sm:py-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-400/80">Succeeded</p>
              <p className="mt-1 text-[26px] font-light tabular-nums text-emerald-200">{ok30d}</p>
            </div>
            <div className="rounded-2xl border border-sky-500/20 bg-sky-950/20 px-4 py-3 sm:px-5 sm:py-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-sky-400/80">Zoho leads</p>
              <p className="mt-1 text-[26px] font-light tabular-nums text-sky-100">{zohoLinkedLeads}</p>
            </div>
          </div>
        </div>
      </div>

      <div>
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-medium text-white">Recent sync activity</h3>
            <p className="text-[12px] text-[#737373]">Newest first · tenant-scoped via your leads</p>
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-[11px] text-[#a3a3a3] transition hover:border-white/[0.16] hover:text-white"
          >
            <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} />
            {latestSyncAt
              ? `Live · ${formatDistanceToNow(new Date(latestSyncAt), { addSuffix: true })}`
              : `Checked ${formatDistanceToNow(lastUpdatedAt, { addSuffix: true })}`}
          </button>
        </div>

        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0a0a0a]">
          <div className="grid grid-cols-[1fr_1fr_0.8fr_auto] gap-3 border-b border-white/[0.06] px-4 py-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#525252] max-md:hidden">
            <span>Lead</span>
            <span>Event</span>
            <span>Status</span>
            <span className="text-right">When</span>
          </div>
          <ul className="divide-y divide-white/[0.06]">
            {recent.length === 0 ? (
              <li className="px-4 py-12 text-center text-[13px] text-[#737373]">
                No sync rows yet — they appear as Zoho webhooks and workers process updates.
              </li>
            ) : (
              recent.map((r) => (
                <li key={r.id} className="px-4 py-4 hover:bg-white/[0.02]">
                  <div className="grid gap-2 md:grid-cols-[1fr_1fr_0.8fr_auto] md:items-center">
                    <div className="font-mono text-[12px] text-[#d4d4d4]">{r.lead_id}</div>
                    <div className="text-[13px] text-[#e5e5e5]">
                      {(r.integration ?? "CRM").toUpperCase()} · {r.event_type ?? "—"}
                      {r.project_name ? <span className="ml-2 text-[#737373]">· {r.project_name}</span> : null}
                    </div>
                    <div className="flex items-center gap-2">
                      {okStatus(r.status) ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-200">
                          <CheckCircle2 className="size-3" />
                          {r.status ?? "ok"}
                        </span>
                      ) : (
                        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200">
                          {r.status ?? "issue"}
                        </span>
                      )}
                    </div>
                    <div className="text-right text-[11px] text-[#525252]">
                      {formatDistanceToNow(new Date(r.created_at), { addSuffix: true })}
                    </div>
                    {r.error_message ? (
                      <p className="md:col-span-4 text-[11px] text-amber-200/90">{r.error_message}</p>
                    ) : null}
                    {r.lead_name || r.zoho_lead_id ? (
                      <p className="md:col-span-4 text-[11px] text-[#737373]">
                        {r.lead_name ? formatLeadLabel(r.lead_name, r.lead_id) : r.lead_id}
                        {r.zoho_lead_id ? ` · Zoho ${r.zoho_lead_id}` : ""}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>

      <div>
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-medium text-white">Zoho-linked leads</h3>
            <p className="text-[12px] text-[#737373]">Live leads created or linked in Zoho</p>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0a0a0a]">
          <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-3 border-b border-white/[0.06] px-4 py-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#525252] max-md:hidden">
            <span>Lead</span>
            <span>Project</span>
            <span>Zoho ID</span>
            <span className="text-right">Created</span>
          </div>
          <ul className="divide-y divide-white/[0.06]">
            {recentLeads.length === 0 ? (
              <li className="px-4 py-10 text-center text-[13px] text-[#737373]">
                No Zoho-linked leads yet. New CRM-created leads will appear here automatically.
              </li>
            ) : (
              recentLeads.map((lead) => (
                <li key={lead.id} className="px-4 py-4 hover:bg-white/[0.02]">
                  <div className="grid gap-2 md:grid-cols-[1fr_1fr_1fr_auto] md:items-center">
                    <div>
                      <p className="text-[13px] font-medium text-[#e5e5e5]">
                        {lead.name?.trim() || "Lead"}
                      </p>
                      <p className="font-mono text-[11px] text-[#737373]">{lead.lead_id}</p>
                    </div>
                    <div className="text-[13px] text-[#d4d4d4]">{lead.project_name ?? "—"}</div>
                    <div className="font-mono text-[12px] text-sky-200">{lead.zoho_lead_id ?? "pending"}</div>
                    <div className="text-right text-[11px] text-[#525252]">
                      {formatDistanceToNow(new Date(lead.created_at), { addSuffix: true })}
                    </div>
                  </div>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>

      <p className={cn("text-center text-[11px] text-[#525252]")}>
        IVVLIN pipes WhatsApp &amp; Instagram into your stack — this page reflects your production sync log.
      </p>
    </div>
  );
}
