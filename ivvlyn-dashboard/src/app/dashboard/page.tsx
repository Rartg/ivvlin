import VaaniHeroCard from "@/components/dashboard/VaaniHeroCard";
import StatCard from "@/components/dashboard/StatCard";
import LeadPipeline from "@/components/dashboard/LeadPipeline";
import LiveInbox from "@/components/dashboard/LiveInbox";
import SiteVisitsTable from "@/components/dashboard/SiteVisitsTable";
import LeadSources from "@/components/dashboard/LeadSources";
import AIActivity from "@/components/dashboard/AIActivity";
import CRMSync from "@/components/dashboard/CRMSync";
import ActivityTimeline from "@/components/dashboard/ActivityTimeline";
import { getUserWithProfile } from "@/lib/auth/getUser";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchLiveDashboardOverview } from "@/lib/dashboard/live-overview";
import Link from "next/link";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ClientHomePage() {
  const auth = await getUserWithProfile();
  const supabase = await createSupabaseServerClient();

  if (!auth?.clientId || !supabase) {
    return (
      <div className="p-8 text-white">
        <h1 className="text-[20px] font-medium">Dashboard</h1>
        <p className="mt-2 text-[13px] text-[#737373]">Sign in to load your live workspace data.</p>
      </div>
    );
  }

  const live = await fetchLiveDashboardOverview(supabase, auth.clientId);

  return (
    <div className="space-y-5 sm:space-y-8">
      <VaaniHeroCard briefingItems={live.briefingItems} delay={0} />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {live.stats.map((stat) => (
          <StatCard key={stat.label} stat={stat} delay={0} />
        ))}
      </section>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-[1.2fr_1fr]">
        <LeadPipeline
          pipeline={live.pipeline}
          conversionRate={live.conversionRate}
          conversionTrend={live.conversionTrend}
          delay={0}
        />
        <LiveInbox leads={live.leads} delay={0} />
      </div>

      <SiteVisitsTable visits={live.siteVisits} delay={0} />

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
        <LeadSources sources={live.leadSources} delay={0} />
        <AIActivity activity={live.aiActivity} delay={0} />
        <CRMSync crmSync={live.crmSync} delay={0} />
      </div>

      <ActivityTimeline items={live.activities} delay={0} />

      <div className="flex justify-end">
        <Link
          href="/dashboard/leads?bucket=hot"
          prefetch
          className="inline-flex h-9 items-center rounded-md border border-[#6C5CE7] bg-transparent px-4 text-[12px] text-white transition-colors hover:bg-[#6C5CE7]"
        >
          View Hot Leads
        </Link>
      </div>
    </div>
  );
}
