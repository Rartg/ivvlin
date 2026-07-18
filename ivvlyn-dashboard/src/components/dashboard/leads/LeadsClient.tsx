"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { MessageCircle, Download } from "lucide-react";
import type { Lead, Channel } from "@/lib/types";
import {
  classifyLeadBucket,
  leadCreatedToday,
  leadIsCold,
  leadIsHot,
  leadIsWarm,
  leadTemperatureStatus,
  parseLeadsFilterParam,
  PIPELINE_BUCKET_LABEL,
  PIPELINE_BUCKET_STYLE,
  type LeadsFilterParam,
  type PipelineBucket,
} from "@/lib/dashboard/pipeline-buckets";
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
import RelativeTime from "@/components/ui/relative-time";
import { buildConversationsPath } from "@/lib/conversations/inbox-filter";
import { cn } from "@/lib/utils";
import { leadInitials } from "@/lib/format/lead-initials";

type FilterKey = LeadsFilterParam;

type Props = {
  leads: Lead[];
  siteVisitLeadIds: string[];
  initialBucket: FilterKey;
  counts: {
    all: number;
    hot: number;
    warm: number;
    cold: number;
    site_visit: number;
    lost: number;
    new?: number;
    qualified?: number;
    closed?: number;
  };
};

type SortKey = "newest" | "score" | "last_active" | "visit_date";
type ChannelKey = "all" | Channel;

const VISIBLE_CHIPS: { value: FilterKey; label: string; countKey: keyof Props["counts"] }[] = [
  { value: "all", label: "All", countKey: "all" },
  { value: "hot", label: "Hot", countKey: "hot" },
  { value: "warm", label: "Warm", countKey: "warm" },
  { value: "cold", label: "Cold", countKey: "cold" },
  { value: "site_visit", label: "Site visit", countKey: "site_visit" },
];

const EXTRA_PIPELINE_CHIPS: PipelineBucket[] = ["new", "qualified", "closed"];

const CHIP_ACTIVE: Partial<Record<FilterKey, string>> = {
  all: "border-violet-400/45 bg-violet-500/20 text-violet-100",
  hot: "border-orange-400/45 bg-orange-500/20 text-orange-100",
  warm: "border-amber-400/45 bg-amber-500/20 text-amber-100",
  cold: "border-sky-400/45 bg-sky-500/20 text-sky-100",
  site_visit: "border-emerald-400/45 bg-emerald-500/20 text-emerald-100",
  new: "border-violet-400/45 bg-violet-500/20 text-violet-100",
  qualified: "border-sky-400/45 bg-sky-500/20 text-sky-100",
  closed: "border-neutral-400/45 bg-white/10 text-neutral-200",
};

const CHANNEL_OPTIONS: { value: ChannelKey; label: string }[] = [
  { value: "all", label: "All channels" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "instagram", label: "Instagram" },
];

const inputClass =
  "h-10 rounded-lg border border-white/15 bg-white/5 text-[13px] text-white placeholder:text-[#8b8b8b] focus-visible:ring-violet-500/30";

function lastContactForLead(lead: Lead) {
  return lead.last_contact ?? lead.last_reply_at ?? lead.created_at ?? null;
}

function filterMatches(lead: Lead, filter: FilterKey, siteVisitLeadIds: Set<string>) {
  if (filter === "all") return true;
  if (filter === "today") return leadCreatedToday(lead.created_at);
  if (filter === "hot") return leadIsHot(lead);
  if (filter === "warm") return leadIsWarm(lead);
  if (filter === "cold") return leadIsCold(lead);
  return classifyLeadBucket(lead, siteVisitLeadIds) === filter;
}

function interestPills(lead: Lead) {
  const project =
    lead.primary_project_name?.trim() ||
    lead.property_interest?.trim() ||
    null;
  return [
    project ? `Project: ${project}` : null,
    lead.budget ? `Budget: ${lead.budget}` : null,
    lead.bhk_preference ? `BHK: ${lead.bhk_preference}` : null,
    lead.location_preference ? `Loc: ${lead.location_preference}` : null,
  ].filter((v): v is string => typeof v === "string");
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

export default function LeadsClient({ leads, siteVisitLeadIds, initialBucket, counts }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const siteVisitSet = useMemo(() => {
    const s = new Set(siteVisitLeadIds);
    for (const l of leads) {
      if (classifyLeadBucket(l, s) === "site_visit") s.add(l.lead_id);
    }
    return s;
  }, [siteVisitLeadIds, leads]);

  function openInbox(leadId: string) {
    router.push(buildConversationsPath(leadId, "all"));
  }

  function setFilter(next: FilterKey) {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("bucket");
    params.delete("filter");
    if (next !== "all") {
      if (next === "today" || next === "cold") params.set("filter", next);
      else params.set("bucket", next);
    }
    const qs = params.toString();
    router.replace(qs ? `/dashboard/leads?${qs}` : "/dashboard/leads", { scroll: false });
  }

  const filterFromUrl = useMemo((): FilterKey => {
    const fromFilter = parseLeadsFilterParam(searchParams.get("filter") ?? undefined);
    if (fromFilter) return fromFilter;
    const fromBucket = parseLeadsFilterParam(searchParams.get("bucket") ?? undefined);
    if (fromBucket) return fromBucket;
    return initialBucket;
  }, [searchParams, initialBucket]);

  const [filter, setFilterState] = useState<FilterKey>(filterFromUrl);
  const [channelFilter, setChannelFilter] = useState<ChannelKey>("all");
  const [sortKey, setSortKey] = useState<SortKey>("newest");
  const [query, setQuery] = useState("");

  useEffect(() => {
    setFilterState(filterFromUrl);
  }, [filterFromUrl]);

  function onFilterClick(next: FilterKey) {
    setFilterState(next);
    setFilter(next);
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const phoneDigits = q.replace(/\D/g, "");
    let list = leads.filter((l) => filterMatches(l, filter, siteVisitSet));

    if (channelFilter !== "all") {
      list = list.filter((l) => l.channel === channelFilter);
    }

    if (q.length) {
      list = list.filter((l) => {
        const n = (l.name ?? "").toLowerCase();
        const p = String(l.phone ?? "").replace(/\D/g, "");
        return n.includes(q) || (phoneDigits.length >= 3 ? p.includes(phoneDigits) : p.includes(q));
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
      const at = a.created_at ? new Date(a.created_at).getTime() : 0;
      const bt = b.created_at ? new Date(b.created_at).getTime() : 0;
      return bt - at;
    });

    return list;
  }, [leads, filter, siteVisitSet, channelFilter, sortKey, query]);

  const extraChips = EXTRA_PIPELINE_CHIPS.filter(
    (b) => !VISIBLE_CHIPS.some((c) => c.value === b) && (counts[b] ?? 0) > 0,
  );

  const activeFilterLabel = useMemo(() => {
    if (filter === "today") return "New today";
    if (filter === "all") return "All";
    if (filter === "cold") return "Cold";
    if (filter === "hot" || filter === "warm") return filter.charAt(0).toUpperCase() + filter.slice(1);
    if (filter === "site_visit") return "Site visit";
    return PIPELINE_BUCKET_LABEL[filter as PipelineBucket] ?? filter;
  }, [filter]);

  return (
    <div className="leads-page flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-[radial-gradient(circle_at_20%_0%,rgba(139,92,246,0.12),transparent_45%),radial-gradient(circle_at_80%_10%,rgba(56,189,248,0.08),transparent_35%),#050507] p-1 sm:p-4">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/5 shadow-[0_10px_30px_rgba(0,0,0,0.35)] backdrop-blur-xl">
        <div className="shrink-0 space-y-4 border-b border-white/10 bg-white/[0.03] p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-[18px] font-medium text-white">Leads</h1>
              <p className="mt-0.5 text-[12px] text-[#888]">
                {counts.all} in pipeline · {filtered.length} shown
                {filter !== "all" ? ` · ${activeFilterLabel}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/dashboard/reports"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-[11px] font-medium text-white hover:bg-white/10"
              >
                <Download size={13} />
                PDF report
              </Link>
              <div className="w-full sm:w-[220px]">
              <Select value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
                <SelectTrigger className={inputClass}>
                  <SelectValue placeholder="Sort by" />
                </SelectTrigger>
                <SelectContent className="border border-white/10 bg-[#111] text-white">
                  <SelectItem value="newest">Newest first</SelectItem>
                  <SelectItem value="score">Score: high to low</SelectItem>
                  <SelectItem value="last_active">Last active</SelectItem>
                  <SelectItem value="visit_date">Visit date</SelectItem>
                </SelectContent>
              </Select>
              </div>
            </div>
          </div>

          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or phone"
            className={inputClass}
          />

          <div>
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5c5c5c]">
              Temperature
            </div>
            <div className="flex flex-wrap gap-1.5">
              {VISIBLE_CHIPS.map(({ value, label, countKey }) => {
                const bucketStyle =
                  value !== "all" && value !== "cold"
                    ? PIPELINE_BUCKET_STYLE[value as PipelineBucket]
                    : null;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => onFilterClick(value)}
                    className={cn(
                      "shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium transition-all duration-200",
                      filter === value
                        ? CHIP_ACTIVE[value]
                        : cn(
                            "border-white/15 bg-white/5 text-[#b4b4b4] hover:text-[#ddd]",
                            bucketStyle?.hoverBorder,
                            value === "site_visit" && filter !== value && "hover:border-emerald-500/40 hover:shadow-[0_0_12px_rgba(16,185,129,0.25)]",
                            value === "hot" && filter !== value && "hover:border-orange-500/40 hover:shadow-[0_0_12px_rgba(255,107,53,0.25)]",
                            value === "warm" && filter !== value && "hover:border-amber-500/40 hover:shadow-[0_0_12px_rgba(245,158,11,0.25)]",
                          ),
                    )}
                  >
                    {label} ({counts[countKey]})
                  </button>
                );
              })}
              {extraChips.map((bucket) => {
                const style = PIPELINE_BUCKET_STYLE[bucket];
                return (
                  <button
                    key={bucket}
                    type="button"
                    onClick={() => onFilterClick(bucket)}
                    className={cn(
                      "shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium transition-all duration-200",
                      filter === bucket
                        ? CHIP_ACTIVE[bucket]
                        : cn(
                            "border-white/15 bg-white/5 text-[#b4b4b4] hover:text-[#ddd]",
                            style.hoverBorder,
                            style.glow,
                          ),
                    )}
                  >
                    {PIPELINE_BUCKET_LABEL[bucket]} ({counts[bucket] ?? 0})
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5c5c5c]">
              Channel
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CHANNEL_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setChannelFilter(opt.value)}
                  className={cn(
                    "shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors",
                    channelFilter === opt.value
                      ? "border-violet-400/45 bg-violet-500/20 text-violet-100"
                      : "border-white/15 bg-white/5 text-[#b4b4b4] hover:border-white/25 hover:text-[#ddd]",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          {filtered.length === 0 ? (
            <div className="m-4 rounded-xl border border-dashed border-white/15 bg-white/[0.03] p-12 text-center text-[13px] text-[#777]">
              No leads match this view.
            </div>
          ) : (
            <>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="border-b border-white/10 hover:bg-transparent">
                      <TableHead className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5c5c5c]">
                        Lead
                      </TableHead>
                      <TableHead className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5c5c5c]">
                        Score
                      </TableHead>
                      <TableHead className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5c5c5c]">
                        Status
                      </TableHead>
                      <TableHead className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5c5c5c]">
                        Channel
                      </TableHead>
                      <TableHead className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5c5c5c]">
                        Source
                      </TableHead>
                      <TableHead className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5c5c5c]">
                        Last contact
                      </TableHead>
                      <TableHead className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5c5c5c]">
                        Interest
                      </TableHead>
                      <TableHead className="text-right text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5c5c5c]">
                        Action
                      </TableHead>
                    </TableRow>
                  </TableHeader>

                  <TableBody>
                    {filtered.map((l) => {
                      const last = lastContactForLead(l);
                      const interest = interestPills(l);
                      const phone = formatLeadPhone(l.phone);
                      return (
                        <TableRow
                          key={l.lead_id}
                          className="cursor-pointer border-white/[0.06] hover:bg-white/[0.04]"
                          onClick={() => openInbox(l.lead_id)}
                        >
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-violet-500/15 text-[12px] font-semibold text-violet-100 ring-1 ring-violet-400/25">
                                {leadInitials(l.name)}
                              </div>
                              <div className="min-w-0">
                                <div className="truncate text-[14px] font-medium text-white">{l.name ?? "Lead"}</div>
                                <div className="truncate text-[12px] text-[#888]">{phone ?? "No phone"}</div>
                              </div>
                            </div>
                          </TableCell>

                          <TableCell>
                            <ScoreBar score={typeof l.score === "number" ? l.score : 0} />
                          </TableCell>

                          <TableCell>
                            <LeadStatusPill status={leadTemperatureStatus(l)} />
                          </TableCell>

                          <TableCell>
                            <ChannelBadge channel={l.channel} />
                          </TableCell>

                          <TableCell className="max-w-[140px] truncate text-[12px] text-[#999]">
                            {l.source ?? "—"}
                          </TableCell>

                          <TableCell className="text-[12px] text-[#999]">
                            {last ? <RelativeTime at={last} /> : "—"}
                          </TableCell>

                          <TableCell>
                            <div className="flex flex-wrap gap-1.5">
                              {interest.slice(0, 2).map((p) => (
                                <span
                                  key={p}
                                  className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-[#aaa]"
                                >
                                  {p}
                                </span>
                              ))}
                              {interest.length === 0 ? <span className="text-[12px] text-[#555]">—</span> : null}
                            </div>
                          </TableCell>

                          <TableCell className="text-right">
                            <button
                              type="button"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/30 bg-violet-500/10 px-3 py-1.5 text-[12px] font-medium text-violet-100 transition-colors hover:bg-violet-500/20"
                              onClick={(e) => {
                                e.stopPropagation();
                                openInbox(l.lead_id);
                              }}
                            >
                              <MessageCircle size={14} />
                              Chat
                            </button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="space-y-2 p-3 md:hidden">
                {filtered.map((l) => {
                  const last = lastContactForLead(l);
                  const interest = interestPills(l);
                  const phone = formatLeadPhone(l.phone);
                  return (
                    <button
                      key={l.lead_id}
                      type="button"
                      onClick={() => openInbox(l.lead_id)}
                      className="w-full rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left transition-colors hover:bg-white/[0.07]"
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-violet-500/15 text-[12px] font-semibold text-violet-100 ring-1 ring-violet-400/25">
                          {leadInitials(l.name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-[14px] font-medium text-white">{l.name ?? "Lead"}</div>
                              <div className="mt-0.5 text-[12px] text-[#888]">{phone ?? "No phone"}</div>
                            </div>
                            <LeadStatusPill status={leadTemperatureStatus(l)} />
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <ChannelBadge channel={l.channel} />
                            <span className="text-[11px] text-[#666]">{l.source ?? "—"}</span>
                          </div>
                          <div className="mt-2">
                            <ScoreBar score={typeof l.score === "number" ? l.score : 0} />
                          </div>
                          {last ? (
                            <div className="mt-1.5 text-[11px] text-[#777]">
                              <RelativeTime at={last} />
                            </div>
                          ) : null}
                          {interest.length > 0 ? (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {interest.slice(0, 2).map((p) => (
                                <span
                                  key={p}
                                  className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-[#aaa]"
                                >
                                  {p}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
