export type VaaniSourceLabel =
  | "Meta Ads"
  | "WhatsApp"
  | "Website"
  | "Manual upload"
  | "Referral"
  | "Google Ads"
  | "Other";

export type SourceRow = {
  source: VaaniSourceLabel;
  leads: number;
  engaged: number;
  qualified: number;
  siteVisits: number;
  conversionPct: number;
};

export type ProjectRow = {
  project: string;
  leads: number;
  hot: number;
  warm: number;
  cold: number;
  engaged: number;
  qualified: number;
  siteVisits: number;
  conversionPct: number;
};

export type VaaniMonthlyReportPayload = {
  clientName: string;
  planName: string;
  periodType: "monthly" | "weekly";
  monthKey: string;
  monthLabel: string;
  generatedAt: string;
  empty: boolean;

  summary: {
    totalLeads: number;
    hot: number;
    warm: number;
    cold: number;
    newLeads: number;
    engaged: number;
    qualified: number;
    siteVisits: number;
    conversionPct: number;
    engagementPct: number;
    qualificationPct: number;
    creditsLimit: number;
    creditsUsed: number;
    creditsLeft: number;
    overbilled: number;
  };

  temperature: { hot: number; warm: number; cold: number; newLeads: number };
  sources: SourceRow[];
  bestSource: VaaniSourceLabel | null;
  weakestSource: VaaniSourceLabel | null;
  projects: ProjectRow[];
  topProject: string | null;
  leastProject: string | null;

  officeHourLeads: number;
  afterOfficeHourLeads: number;
  afterOfficeHourPct: number;
  hourDistribution: { hour: number; label: string; count: number }[];
  bestHour: string;
  timeOfDay: { morning: number; afternoon: number; evening: number; night: number };

  dailyTrend: { date: string; label: string; count: number }[];
  peakDay: string | null;
  lowDay: string | null;

  followUp: {
    automatedReplies: number;
    followUpsSent: number;
    leadsReplied: number;
    replyRatePct: number;
    avgFirstResponseMin: number | null;
    dataAvailable: boolean;
  };

  handover: {
    assignedToSales: number;
    hotPending: number;
    qualifiedNotContacted: number;
    siteVisitPending: number;
  };

  insights: string[];
  recommendations: string[];
};
