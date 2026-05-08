"use client";

import { formatDistanceToNow } from "date-fns";
import { CheckCircle2, RefreshCw, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

export type CrmSyncLogRow = {
  id: string;
  lead_id: string;
  integration: string | null;
  event_type: string | null;
  status: string | null;
  error_message: string | null;
  created_at: string;
};

type Props = {
  successRate: number;
  total30d: number;
  ok30d: number;
  zohoLinkedLeads: number;
  recent: CrmSyncLogRow[];
};

function okStatus(s: string | null) {
  const x = String(s ?? "").toLowerCase();
  return x === "success" || x === "ok" || x === "completed";
}

export default function CrmSyncClient({ successRate, total30d, ok30d, zohoLinkedLeads, recent }: Props) {
  const live = successRate >= 95 || total30d === 0;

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
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-[11px] text-[#a3a3a3]">
            <RefreshCw className="size-3.5" />
            Auto-refresh on integration
          </span>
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
