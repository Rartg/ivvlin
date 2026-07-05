"use client";

import Link from "next/link";
import { useDashboardTheme } from "@/contexts/DashboardThemeContext";
import { dashPrimaryBtn } from "@/lib/dashboard/theme-classes";
import { cn } from "@/lib/utils";
import VaaniHeroCard from "@/components/dashboard/VaaniHeroCard";
import StatCard from "@/components/dashboard/StatCard";
import LeadPipeline from "@/components/dashboard/LeadPipeline";
import LiveInbox from "@/components/dashboard/LiveInbox";
import SiteVisitsTable from "@/components/dashboard/SiteVisitsTable";
import LeadSources from "@/components/dashboard/LeadSources";
import AIActivity from "@/components/dashboard/AIActivity";
import CRMSync from "@/components/dashboard/CRMSync";
import ActivityTimeline from "@/components/dashboard/ActivityTimeline";
import type { LiveDashboardOverview } from "@/lib/dashboard/live-overview";
import { adminLeadsHref } from "@/lib/dashboard/admin-tenant-links";

type Props = {
  live: LiveDashboardOverview;
  adminClientId?: string | null;
};

export default function LiveDashboardHome({ live, adminClientId }: Props) {
  const { isLight } = useDashboardTheme();
  const hotLeadsHref = adminClientId
    ? adminLeadsHref(adminClientId, { bucket: "hot" })
    : "/dashboard/leads?bucket=hot";

  return (
    <div className="space-y-5 sm:space-y-8">
      <VaaniHeroCard briefingItems={live.briefingItems} delay={0} />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {live.stats.map((stat) => (
          <StatCard key={stat.label} stat={stat} />
        ))}
      </section>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-[1.2fr_1fr]">
        <LeadPipeline
          pipeline={live.pipeline}
          conversionRate={live.conversionRate}
          conversionTrend={live.conversionTrend}
          delay={0}
          adminClientId={adminClientId}
        />
        <LiveInbox leads={live.leads} delay={0} adminClientId={adminClientId} />
      </div>

      <SiteVisitsTable visits={live.siteVisits} delay={0} />

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
        <LeadSources sources={live.leadSources} delay={0} />
        <AIActivity activity={live.aiActivity} delay={0} />
        <CRMSync crmSync={live.crmSync} delay={0} />
      </div>

      <ActivityTimeline items={live.activities} delay={0} />

      <div className="flex justify-end">
        <Link href={hotLeadsHref} prefetch className={cn(dashPrimaryBtn(isLight))}>
          View Hot Leads
        </Link>
      </div>
    </div>
  );
}
