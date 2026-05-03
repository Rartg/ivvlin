"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { Lead, Channel } from "@/lib/types";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import ScoreBar from "@/components/dashboard/ScoreBar";
import LeadStatusPill from "@/components/dashboard/LeadStatusPill";
import ChannelBadge from "@/components/dashboard/ChannelBadge";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { buildConversationsPath } from "@/lib/conversations/inbox-filter";

type Props = {
  leads: Lead[];
  counts: {
    all: number;
    hot: number;
    warm: number;
    cold: number;
    lost: number;
  };
};

type TabKey = "all" | "hot" | "warm" | "cold";
type SortKey = "newest" | "score" | "last_active" | "visit_date";
type ChannelKey = "all" | Channel;

function lastContactForLead(lead: Lead) {
  return lead.last_contact ?? lead.last_reply_at ?? lead.created_at ?? null;
}

function tabMatches(lead: Lead, tab: TabKey) {
  if (tab === "all") return true;
  const score = typeof lead.score === "number" ? lead.score : 0;
  if (tab === "hot") return lead.status === "hot" || score >= 70;
  if (tab === "warm") return lead.status === "warm" || (score >= 50 && score < 70);
  if (tab === "cold") return lead.status === "cold" || score < 50;

  return true;
}

function interestPills(lead: Lead) {
  return [
    lead.budget ? `Budget: ${lead.budget}` : null,
    lead.bhk_preference ? `BHK: ${lead.bhk_preference}` : null,
    lead.location_preference ? `Loc: ${lead.location_preference}` : null,
  ].filter((v): v is string => typeof v === "string");
}

export default function LeadsClient({ leads, counts }: Props) {
  const router = useRouter();

  function openInbox(leadId: string) {
    router.push(buildConversationsPath(leadId, "all"));
  }

  const [tab, setTab] = useState<TabKey>("all");
  const [channelFilter, setChannelFilter] = useState<ChannelKey>("all");
  const [sortKey, setSortKey] = useState<SortKey>("newest");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();

    let list = leads.filter((l) => tabMatches(l, tab));

    if (channelFilter !== "all") {
      list = list.filter((l) => l.channel === channelFilter);
    }

    if (q.length) {
      list = list.filter((l) => {
        const n = (l.name ?? "").toLowerCase();
        const p = (l.phone ?? "").toLowerCase();
        return n.includes(q) || p.includes(q);
      });
    }

    list = [...list];
    list.sort((a, b) => {
      if (sortKey === "score") return (b.score ?? 0) - (a.score ?? 0);
      if (sortKey === "last_active") {
        const at = lastContactForLead(a) ? new Date(lastContactForLead(a) as string).getTime() : 0;
        const bt = lastContactForLead(b) ? new Date(lastContactForLead(b) as string).getTime() : 0;
        return bt - at;
      }
      if (sortKey === "visit_date") {
        const av = a.visit_date ? new Date(`${a.visit_date}T00:00:00`).getTime() : 0;
        const bv = b.visit_date ? new Date(`${b.visit_date}T00:00:00`).getTime() : 0;
        return bv - av;
      }
      // newest
      const at = a.created_at ? new Date(a.created_at).getTime() : 0;
      const bt = b.created_at ? new Date(b.created_at).getTime() : 0;
      return bt - at;
    });

    return list;
  }, [leads, tab, channelFilter, sortKey, query]);

  return (
    <div className="p-0 text-white">
      <div className="sticky top-0 z-10 border-b border-white/[0.06] bg-black/85 px-6 py-4 backdrop-blur-md md:px-8">
        <div className="mb-4 md:hidden">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-400/80">Pipeline</p>
          <h1 className="mt-1 text-[20px] font-semibold">Leads</h1>
        </div>
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div className="min-w-0 flex-1">
            <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
              <TabsList className="h-auto flex-wrap gap-1 bg-transparent p-0">
                <TabsTrigger
                  value="all"
                  className="rounded-full border border-transparent px-3 py-1.5 text-[12px] text-neutral-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-violet-500/40 data-active:border-violet-500/50 data-active:bg-violet-500/20 data-active:text-violet-50 dark:hover:bg-white/10 dark:hover:text-white dark:data-active:bg-violet-500/20 dark:data-active:text-violet-50"
                >
                  All ({counts.all})
                </TabsTrigger>
                <TabsTrigger
                  value="hot"
                  className="rounded-full border border-transparent px-3 py-1.5 text-[12px] text-neutral-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-violet-500/40 data-active:border-violet-500/50 data-active:bg-violet-500/20 data-active:text-violet-50 dark:hover:bg-white/10 dark:hover:text-white dark:data-active:bg-violet-500/20 dark:data-active:text-violet-50"
                >
                  Hot ({counts.hot})
                </TabsTrigger>
                <TabsTrigger
                  value="warm"
                  className="rounded-full border border-transparent px-3 py-1.5 text-[12px] text-neutral-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-violet-500/40 data-active:border-violet-500/50 data-active:bg-violet-500/20 data-active:text-violet-50 dark:hover:bg-white/10 dark:hover:text-white dark:data-active:bg-violet-500/20 dark:data-active:text-violet-50"
                >
                  Warm ({counts.warm})
                </TabsTrigger>
                <TabsTrigger
                  value="cold"
                  className="rounded-full border border-transparent px-3 py-1.5 text-[12px] text-neutral-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-violet-500/40 data-active:border-violet-500/50 data-active:bg-violet-500/20 data-active:text-violet-50 dark:hover:bg-white/10 dark:hover:text-white dark:data-active:bg-violet-500/20 dark:data-active:text-violet-50"
                >
                  Cold ({counts.cold})
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <div className="flex w-full flex-col items-stretch gap-3 sm:flex-row sm:items-center md:w-auto">
            <div className="w-full sm:w-[200px]">
              <Select value={channelFilter} onValueChange={(v) => setChannelFilter(v as ChannelKey)}>
                <SelectTrigger className="h-10 rounded-xl border-[#2a2a2a] bg-[#111] text-white hover:bg-[#161616] hover:text-white dark:hover:bg-[#161616]">
                  <SelectValue placeholder="All Channels" />
                </SelectTrigger>
                <SelectContent className="border border-[#2a2a2a] bg-[#141414] text-white">
                  <SelectItem value="all" className="text-white focus:bg-white/10 focus:text-white">
                    All Channels
                  </SelectItem>
                  <SelectItem value="whatsapp" className="text-white focus:bg-white/10 focus:text-white">
                    WhatsApp
                  </SelectItem>
                  <SelectItem value="instagram" className="text-white focus:bg-white/10 focus:text-white">
                    Instagram
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="w-full sm:w-[230px]">
              <Select value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
                <SelectTrigger className="h-10 rounded-xl border-[#2a2a2a] bg-[#111] text-white hover:bg-[#161616] hover:text-white dark:hover:bg-[#161616]">
                  <SelectValue placeholder="Newest First" />
                </SelectTrigger>
                <SelectContent className="border border-[#2a2a2a] bg-[#141414] text-white">
                  <SelectItem value="newest" className="text-white focus:bg-white/10 focus:text-white">
                    Newest First
                  </SelectItem>
                  <SelectItem value="score" className="text-white focus:bg-white/10 focus:text-white">
                    Score: High to Low
                  </SelectItem>
                  <SelectItem value="last_active" className="text-white focus:bg-white/10 focus:text-white">
                    Last Active
                  </SelectItem>
                  <SelectItem value="visit_date" className="text-white focus:bg-white/10 focus:text-white">
                    Visit Date
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="w-full sm:w-[260px]">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name or phone"
                className="h-10 rounded-xl border-[#2a2a2a] bg-[#111] text-white placeholder:text-[#525252]"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="px-6 py-6 md:px-8">
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.1] bg-[#0a0a0a] p-12 text-center text-[13px] text-[#737373]">
            No leads match this view.
          </div>
        ) : (
          <>
          <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-white/[0.08] hover:bg-transparent">
                <TableHead className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#525252]">Lead</TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#525252]">Score</TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#525252]">Status</TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#525252]">Channel</TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#525252]">Source</TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#525252]">Last Contact</TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#525252]">Interest</TableHead>
                <TableHead className="text-right text-[11px] font-semibold uppercase tracking-[0.14em] text-[#525252]">Action</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {filtered.map((l) => {
                const last = lastContactForLead(l);
                const timeAgo = last ? formatDistanceToNow(new Date(last), { addSuffix: false }) : "—";
                const interest = interestPills(l);
                return (
                  <TableRow
                    key={l.lead_id}
                    className="cursor-pointer border-white/[0.04] hover:bg-white/[0.03]"
                    onClick={() => openInbox(l.lead_id)}
                  >
                    <TableCell className="font-medium text-white">
                      <div>{l.name ?? "Lead"}</div>
                      <div className="mt-1 text-[12px] text-[#737373]">{l.phone ?? ""}</div>
                      <div className="mt-0.5 text-[12px] text-[#525252]">{l.email ?? "—"}</div>
                    </TableCell>

                    <TableCell>
                      <ScoreBar score={typeof l.score === "number" ? l.score : 0} />
                    </TableCell>

                    <TableCell>
                      <LeadStatusPill status={l.status} />
                    </TableCell>

                    <TableCell>
                      <ChannelBadge channel={l.channel} />
                    </TableCell>

                    <TableCell className="text-[#a3a3a3]">{l.source ?? "—"}</TableCell>

                    <TableCell className="text-[#a3a3a3]">{timeAgo} ago</TableCell>

                    <TableCell>
                      <div className="flex flex-wrap gap-2">
                        {interest.slice(0, 3).map((p) => (
                          <span key={p} className="rounded-full border border-white/[0.1] px-3 py-1 text-[11px] text-[#a3a3a3]">
                            {p}
                          </span>
                        ))}
                        {interest.length === 0 ? <span className="text-[12px] text-[#525252]">—</span> : null}
                      </div>
                    </TableCell>

                    <TableCell className="text-right">
                      <Button
                        variant="secondary"
                        className="rounded-lg border border-violet-500/30 bg-violet-500/10 text-violet-100 hover:bg-violet-500/20"
                        onClick={(e) => {
                          e.stopPropagation();
                          openInbox(l.lead_id);
                        }}
                      >
                        Open chat →
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          </div>
          <div className="space-y-3 md:hidden">
            {filtered.map((l) => {
              const last = lastContactForLead(l);
              const timeAgo = last ? formatDistanceToNow(new Date(last), { addSuffix: false }) : "—";
              const interest = interestPills(l);
              return (
                <div key={l.lead_id} className="rounded-2xl border border-white/[0.08] bg-[#0a0a0a] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[14px] font-medium text-white">{l.name ?? "Lead"}</div>
                      <div className="mt-1 text-[12px] text-[#737373]">{l.phone ?? ""}</div>
                      <div className="mt-0.5 text-[12px] text-[#525252]">{l.email ?? "—"}</div>
                    </div>
                    <LeadStatusPill status={l.status} />
                  </div>
                  <div className="mt-2 inline-flex items-center gap-2">
                    <ChannelBadge channel={l.channel} />
                  </div>
                  <div className="mt-2">
                    <ScoreBar score={typeof l.score === "number" ? l.score : 0} />
                  </div>
                  <div className="mt-2 text-[12px] text-[#a3a3a3]">
                    {l.source ?? "—"} · {timeAgo} ago
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {interest.slice(0, 3).map((p) => (
                      <span key={p} className="rounded-full border border-white/[0.1] px-2 py-0.5 text-[11px] text-[#a3a3a3]">
                        {p}
                      </span>
                    ))}
                  </div>
                  <div className="mt-3">
                    <Button
                      variant="secondary"
                      className="rounded-lg border border-violet-500/30 bg-violet-500/10 text-violet-100"
                      onClick={() => openInbox(l.lead_id)}
                    >
                      Open chat →
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
          </>
        )}
      </div>
    </div>
  );
}

