import VaaniHeroCard from "@/components/dashboard/VaaniHeroCard";
import StatCard from "@/components/dashboard/StatCard";
import LeadPipeline from "@/components/dashboard/LeadPipeline";
import LiveInbox from "@/components/dashboard/LiveInbox";
import SiteVisitsTable from "@/components/dashboard/SiteVisitsTable";
import LeadSources from "@/components/dashboard/LeadSources";
import AIActivity from "@/components/dashboard/AIActivity";
import CRMSync from "@/components/dashboard/CRMSync";
import ActivityTimeline from "@/components/dashboard/ActivityTimeline";
import {
  activities,
  aiActivity,
  briefingItems,
  crmSync,
  dashboardStats,
  leadSources,
  leads,
  pipeline,
  siteVisits,
} from "@/lib/mock-data";
import type { DashboardStat } from "@/lib/mock-data";
import type { OutboundJobQueueCounts } from "@/lib/inbox/messaging-queue-counts";
import { fetchOutboundJobCounts } from "@/lib/inbox/messaging-queue-counts";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { Button } from "@/components/ui/button";
import { addDays } from "date-fns";
import { sparklineToward } from "@/lib/dashboard/sparkline";
import { messageTableLeadUuidKeys } from "@/lib/conversations/n8n-messages";

function statsFromQueueCounts(q: OutboundJobQueueCounts, weeklyOutboundMsgs: number): DashboardStat[] {
  const attention = q.failed > 0 || q.dead > 0 || q.pending > 15 || q.processing > 5;
  const busyHint =
    weeklyOutboundMsgs > 0
      ? `${weeklyOutboundMsgs} outbound messages logged this week`
      : "Queue is quiet — inbox still captures every reply";
  return [
    {
      label: "Outbound · Pending",
      value: q.pending,
      trend: q.pending > 0 ? "Jobs waiting to send" : busyHint,
      trendUp: !attention,
      sparkline: sparklineToward(q.pending),
      sparkColor: "#a78bfa",
    },
    {
      label: "Outbound · Processing",
      value: q.processing,
      trend: "Currently sending",
      trendUp: q.processing <= 5,
      sparkline: sparklineToward(q.processing),
      sparkColor: "#34d399",
    },
    {
      label: "Outbound · Failed",
      value: q.failed,
      trend: q.failed > 0 ? "Retry or inspect failures" : "No failed jobs",
      trendUp: q.failed === 0,
      valueColor: q.failed > 0 ? "#F59E0B" : undefined,
      sparkline: sparklineToward(q.failed),
      sparkColor: q.failed > 0 ? "#fbbf24" : "#6ee7b7",
    },
    {
      label: "Outbound · Dead",
      value: q.dead,
      trend: q.dead > 0 ? "Exceeded retries — manual fix" : "None stuck",
      trendUp: q.dead === 0,
      valueColor: q.dead > 0 ? "#EF4444" : undefined,
      sparkline: sparklineToward(q.dead),
      sparkColor: q.dead > 0 ? "#f87171" : "#6ee7b7",
    },
  ];
}

async function engagementFallbackStats(
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>,
  clientId: string,
  svc: ReturnType<typeof createServiceRoleClient>
): Promise<DashboardStat[]> {
  const since = addDays(new Date(), -7);
  since.setHours(0, 0, 0, 0);
  const sinceIso = since.toISOString();
  const db = svc ?? supabase;

  const [{ count: lead7 }, { count: out7 }, { count: in7 }, { count: visitsUpcoming }] = await Promise.all([
    supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .gte("created_at", sinceIso),
    supabase
      .from("conversations")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .eq("direction", "outbound")
      .gte("timestamp", sinceIso),
    supabase
      .from("conversations")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .eq("direction", "inbound")
      .gte("timestamp", sinceIso),
    db
      .from("site_visits")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .gte("scheduled_at", new Date().toISOString()),
  ]);

  const L = lead7 ?? 0;
  let O = out7 ?? 0;
  let I = in7 ?? 0;
  const V = visitsUpcoming ?? 0;

  if (svc) {
    const { data: lr } = await svc.from("leads").select("id").eq("client_id", clientId).limit(4000);
    const uuids = messageTableLeadUuidKeys((lr ?? []).map((r) => String((r as { id: string }).id)));
    const slice = uuids.slice(0, 500);
    if (slice.length) {
      const [{ count: mo }, { count: mi }] = await Promise.all([
        svc
          .from("messages")
          .select("id", { count: "exact", head: true })
          .in("lead_id", slice)
          .gte("created_at", sinceIso)
          .eq("direction", "outbound"),
        svc
          .from("messages")
          .select("id", { count: "exact", head: true })
          .in("lead_id", slice)
          .gte("created_at", sinceIso)
          .eq("direction", "inbound"),
      ]);
      O = Math.max(O, mo ?? 0);
      I = Math.max(I, mi ?? 0);
    }
  }

  return [
    {
      label: "New leads (7d)",
      value: L,
      trend: "Fresh pipeline from WhatsApp & Instagram",
      trendUp: true,
      sparkline: sparklineToward(L),
      sparkColor: "#a78bfa",
    },
    {
      label: "Outbound messages (7d)",
      value: O,
      trend: "Vaani + team replies logged",
      trendUp: true,
      sparkline: sparklineToward(O),
      sparkColor: "#34d399",
    },
    {
      label: "Inbound messages (7d)",
      value: I,
      trend: "Customer engagement volume",
      trendUp: true,
      sparkline: sparklineToward(I),
      sparkColor: "#38bdf8",
    },
    {
      label: "Upcoming site visits",
      value: V,
      trend: "Scheduled from chat",
      trendUp: true,
      sparkline: sparklineToward(V),
      sparkColor: "#f472b6",
    },
  ];
}

export default async function ClientHomePage() {
  let queueCounts: OutboundJobQueueCounts | null = null;
  let statsForCards: DashboardStat[] = dashboardStats;
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    const { data: sessionData } = await supabase.auth.getSession();
    const session = sessionData.session;
    if (session) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("client_id")
        .eq("id", session.user.id)
        .maybeSingle();
      const clientId = (profile as { client_id?: string | null } | null)?.client_id ?? null;
      const svc = createServiceRoleClient();
      if (svc && clientId) {
        queueCounts = await fetchOutboundJobCounts(svc, clientId);
        const since = addDays(new Date(), -7);
        since.setHours(0, 0, 0, 0);
        const { count: weeklyOutbound } = await supabase
          .from("conversations")
          .select("id", { count: "exact", head: true })
          .eq("client_id", clientId)
          .eq("direction", "outbound")
          .gte("timestamp", since.toISOString());
        const w = weeklyOutbound ?? 0;
        const qSum =
          (queueCounts?.pending ?? 0) +
          (queueCounts?.processing ?? 0) +
          (queueCounts?.failed ?? 0) +
          (queueCounts?.dead ?? 0);
        statsForCards =
          qSum > 0
            ? statsFromQueueCounts(queueCounts, w)
            : await engagementFallbackStats(supabase, clientId, svc);
      }
    }
  }

  return (
    <div className="space-y-5 sm:space-y-8">
      <VaaniHeroCard briefingItems={briefingItems} delay={0} />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statsForCards.map((stat, index) => (
          <StatCard key={stat.label} stat={stat} delay={0.08 * (index + 1)} />
        ))}
      </section>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-[1.2fr_1fr]">
        <LeadPipeline pipeline={pipeline} delay={0.16} />
        <LiveInbox leads={leads} delay={0.24} />
      </div>

      <SiteVisitsTable visits={siteVisits} delay={0.32} />

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
        <LeadSources sources={leadSources} delay={0.4} />
        <AIActivity activity={aiActivity} delay={0.48} />
        <CRMSync crmSync={crmSync} delay={0.56} />
      </div>

      <ActivityTimeline items={activities} delay={0.64} />

      <div className="flex justify-end">
        <Button className="h-9 rounded-md border border-[#6C5CE7] bg-transparent px-4 text-[12px] text-white hover:bg-[#6C5CE7]">
          View Hot Leads
        </Button>
      </div>
    </div>
  );
}
