/** Shared lead pipeline bucket logic (dashboard widget + leads page filters). */

import { resolveLeadScore, type EngagementScoreInput } from "@/lib/leads/engagement-score";
import {
  leadIsColdByScore,
  leadIsHotByScore,
  leadIsWarmByScore,
  temperatureFromScore,
} from "@/lib/leads/temperature";

export type PipelineBucket =
  | "new"
  | "qualified"
  | "warm"
  | "hot"
  | "site_visit"
  | "closed";

export const PIPELINE_BUCKET_ORDER: PipelineBucket[] = [
  "new",
  "qualified",
  "warm",
  "hot",
  "site_visit",
  "closed",
];

export const PIPELINE_BUCKET_LABEL: Record<PipelineBucket, string> = {
  new: "New",
  qualified: "Qualified",
  warm: "Warm",
  hot: "Hot",
  site_visit: "Site Visit",
  closed: "Closed",
};

export const PIPELINE_BUCKET_HREF: Record<PipelineBucket, string> = {
  new: "/dashboard/leads?bucket=new",
  qualified: "/dashboard/leads?bucket=qualified",
  warm: "/dashboard/leads?bucket=warm",
  hot: "/dashboard/leads?bucket=hot",
  site_visit: "/dashboard/leads?bucket=site_visit",
  closed: "/dashboard/leads?bucket=closed",
};

/** Hover / glow accent per bucket */
export const PIPELINE_BUCKET_STYLE: Record<
  PipelineBucket,
  { hoverBorder: string; glow: string; text: string; bg: string; activeText: string }
> = {
  new: {
    hoverBorder: "hover:border-violet-500/55",
    glow: "hover:shadow-[0_0_20px_rgba(139,92,246,0.35)]",
    text: "group-hover:text-violet-300",
    bg: "hover:bg-violet-500/10",
    activeText: "text-violet-300",
  },
  qualified: {
    hoverBorder: "hover:border-sky-500/55",
    glow: "hover:shadow-[0_0_20px_rgba(56,189,248,0.35)]",
    text: "group-hover:text-sky-300",
    bg: "hover:bg-sky-500/10",
    activeText: "text-sky-300",
  },
  warm: {
    hoverBorder: "hover:border-amber-500/55",
    glow: "hover:shadow-[0_0_20px_rgba(245,158,11,0.35)]",
    text: "group-hover:text-amber-300",
    bg: "hover:bg-amber-500/10",
    activeText: "text-amber-300",
  },
  hot: {
    hoverBorder: "hover:border-orange-500/55",
    glow: "hover:shadow-[0_0_20px_rgba(255,107,53,0.45)]",
    text: "group-hover:text-orange-300",
    bg: "hover:bg-orange-500/10",
    activeText: "text-orange-300",
  },
  site_visit: {
    hoverBorder: "hover:border-emerald-500/55",
    glow: "hover:shadow-[0_0_20px_rgba(16,185,129,0.35)]",
    text: "group-hover:text-emerald-300",
    bg: "hover:bg-emerald-500/10",
    activeText: "text-emerald-300",
  },
  closed: {
    hoverBorder: "hover:border-neutral-400/45",
    glow: "hover:shadow-[0_0_20px_rgba(163,163,163,0.2)]",
    text: "group-hover:text-neutral-200",
    bg: "hover:bg-white/[0.06]",
    activeText: "text-neutral-200",
  },
};

const SITE_VISIT_STAGES = new Set([
  "site_visit_booked",
  "site_visit_completed",
  "site_visit_no_show",
  "visit_scheduled",
  "visited",
  "visit_time_collected",
  "visit_day_collected",
  "visit_push",
]);

const CLOSED_STAGES = new Set(["closed_won", "closed_lost", "won", "lost"]);
/** CRM stages that mean "qualified" only when score is still cold (≤25). */
const QUALIFIED_STAGES = new Set(["qualified", "negotiating", "negotiation", "interested"]);

function hasQualificationSignals(lead: LeadBucketInput): boolean {
  return Boolean(
    String(lead.bhk_preference ?? "").trim() ||
      String(lead.budget ?? "").trim() ||
      String(lead.location_preference ?? "").trim(),
  );
}

export type LeadBucketInput = EngagementScoreInput & {
  lead_id?: string;
  stage?: string | null;
  status?: string | null;
};

function leadScoreValue(lead: LeadBucketInput): number {
  if (typeof lead.score === "number" && !Number.isNaN(lead.score)) return lead.score;
  if (lead.score != null && !Number.isNaN(Number(lead.score))) return Number(lead.score);
  return resolveLeadScore(lead);
}

/** Temperature from score only — cold ≤25, warm 26–69, hot ≥70. */
export function leadIsHot(lead: LeadBucketInput): boolean {
  return leadIsHotByScore({ score: leadScoreValue(lead) });
}

export function leadIsWarm(lead: LeadBucketInput): boolean {
  return leadIsWarmByScore({ score: leadScoreValue(lead) });
}

export function leadIsCold(lead: LeadBucketInput): boolean {
  return leadIsColdByScore({ score: leadScoreValue(lead) });
}

/** Display / pill status derived from score (ignores stale DB status). */
export function leadTemperatureStatus(lead: LeadBucketInput): "hot" | "warm" | "cold" {
  return temperatureFromScore(leadScoreValue(lead));
}

export function leadCreatedToday(createdAt: string | null | undefined, tz = "Asia/Kolkata"): boolean {
  if (!createdAt) return false;
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(new Date(createdAt)) === fmt.format(new Date());
}

export function leadIsSiteVisitBucket(
  leadId: string,
  stage: string | null | undefined,
  status: string | null | undefined,
  siteVisitLeadIds: Set<string>,
): boolean {
  if (siteVisitLeadIds.has(leadId)) return true;
  const s = String(stage ?? "").toLowerCase();
  const st = String(status ?? "").toLowerCase();
  if (SITE_VISIT_STAGES.has(s)) return true;
  if (st === "visit") return true;
  if (s.includes("site_visit") || s.includes("visit_booked")) return true;
  return false;
}

export function classifyLeadBucket(
  lead: LeadBucketInput,
  siteVisitLeadIds: Set<string>,
): PipelineBucket {
  const leadId = String(lead.lead_id ?? "");
  const stage = String(lead.stage ?? "").toLowerCase();
  const status = String(lead.status ?? "").toLowerCase();

  if (leadIsSiteVisitBucket(leadId, stage, status, siteVisitLeadIds)) return "site_visit";
  if (CLOSED_STAGES.has(stage) || status === "closed" || status === "lost") return "closed";

  // Score bands first — hot/warm must not be swallowed by early CRM stages like "contacted".
  if (leadIsHot(lead)) return "hot";
  if (leadIsWarm(lead)) return "warm";

  // Cold (≤25) but shared BHK / budget / location → qualified nurture bucket.
  if (QUALIFIED_STAGES.has(stage) || (leadIsCold(lead) && hasQualificationSignals(lead))) {
    return "qualified";
  }

  return "new";
}

export function stageLabelToBucket(stageLabel: string): PipelineBucket | null {
  const key = stageLabel.toLowerCase().replace(/\s+/g, "_");
  if (key === "site_visit") return "site_visit";
  if (PIPELINE_BUCKET_ORDER.includes(key as PipelineBucket)) return key as PipelineBucket;
  return null;
}

export type LeadsFilterParam = PipelineBucket | "all" | "cold" | "today";

export function parseLeadsFilterParam(raw: string | undefined): LeadsFilterParam | null {
  if (!raw?.trim()) return null;
  const v = raw.trim().toLowerCase();
  if (v === "all") return "all";
  if (v === "today") return "today";
  if (v === "cold") return "cold";
  return parseLeadsBucketParam(raw);
}

export function parseLeadsBucketParam(raw: string | undefined): PipelineBucket | "all" | null {
  if (!raw?.trim()) return null;
  const v = raw.trim().toLowerCase();
  if (v === "all") return "all";
  if (v === "site_visit" || v === "sitevisit" || v === "visit") return "site_visit";
  if (PIPELINE_BUCKET_ORDER.includes(v as PipelineBucket)) return v as PipelineBucket;
  // Legacy temperature tabs
  if (v === "hot" || v === "warm" || v === "cold") {
    if (v === "cold") return "new";
    return v as PipelineBucket;
  }
  return null;
}

export function countLeadsByBucket(
  rows: LeadBucketInput[],
  siteVisitLeadIds: Set<string>,
): Record<PipelineBucket, number> {
  const counts: Record<PipelineBucket, number> = {
    new: 0,
    qualified: 0,
    warm: 0,
    hot: 0,
    site_visit: 0,
    closed: 0,
  };
  for (const l of rows) {
    counts[classifyLeadBucket(l, siteVisitLeadIds)] += 1;
  }
  return counts;
}

export function pipelineFromLeads(
  rows: LeadBucketInput[],
  siteVisitLeadIds: Set<string>,
): {
  pipeline: { stage: string; count: number; isActive: boolean; bucket: PipelineBucket }[];
  activeStage: string;
  siteVisitCount: number;
} {
  const counts = countLeadsByBucket(rows, siteVisitLeadIds);
  const ordered = PIPELINE_BUCKET_ORDER.map((bucket) => ({
    stage: PIPELINE_BUCKET_LABEL[bucket],
    count: counts[bucket],
    bucket,
  }));
  const stagePriority = ["Closed", "Site Visit", "Hot", "Warm", "Qualified", "New"];
  const activeStage =
    stagePriority.find((name) => ordered.some((c) => c.stage === name && c.count > 0)) ?? "New";
  return {
    pipeline: ordered.map((c) => ({
      ...c,
      isActive: c.stage === activeStage,
    })),
    activeStage,
    siteVisitCount: counts.site_visit,
  };
}
