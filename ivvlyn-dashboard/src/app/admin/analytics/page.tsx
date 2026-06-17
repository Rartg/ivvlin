import Link from "next/link";
import { createAdminDataClient, fetchAdminClients } from "@/lib/admin/clients-query";
import { fetchPlatformOverview, formatInr } from "@/lib/admin/platform-overview";

export const dynamic = "force-dynamic";

export default async function AdminAnalyticsPage() {
  const supabase = await createAdminDataClient();
  if (!supabase) {
    return <div className="p-8 text-[#737373]">Configure Supabase to load analytics.</div>;
  }

  const [overview, clients] = await Promise.all([fetchPlatformOverview(supabase), fetchAdminClients(supabase)]);

  return (
    <div className="space-y-6 sm:space-y-8">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-violet-400/90">Analytics</p>
        <h1 className="mt-2 text-[26px] font-semibold tracking-tight text-white">Platform analytics</h1>
        <p className="mt-1 text-[13px] text-[#737373]">
          Cross-tenant rollups for {overview.monthLabel}. Open a client dashboard for full Vaani analytics.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: "Leads MTD", value: overview.totals.leadsMtd.toLocaleString("en-IN") },
          { label: "Hot leads", value: overview.totals.hotLeads.toLocaleString("en-IN") },
          { label: "Claude tokens", value: overview.totals.tokens.toLocaleString("en-IN") },
          { label: "Claude cost", value: formatInr(overview.totals.claudeCostInr, 0) },
          { label: "Platform cost", value: formatInr(overview.totals.totalCostInr, 0) },
          { label: "Cost / lead", value: overview.totals.leadsMtd > 0 ? formatInr(overview.totals.costPerLeadInr) : "—" },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-[#252525] bg-gradient-to-b from-[#111] to-[#0c0c0c] p-5"
          >
            <div className="text-[10px] uppercase tracking-[0.12em] text-[#6b6b6b]">{card.label}</div>
            <div className="mt-2 text-[28px] font-light text-white">{card.value}</div>
          </div>
        ))}
      </div>

      <div>
        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#555]">Per-client dashboards</div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {clients.map((c) => {
            const cost = overview.clients.find((row) => row.clientId === c.id);
            return (
              <Link
                key={c.id}
                href={`/admin/tenant/${encodeURIComponent(c.id)}`}
                className="rounded-xl border border-[#1A1A1A] bg-[#0D0D0D] p-4 transition-colors hover:border-violet-500/40"
              >
                <div className="font-medium text-white">{c.business_name}</div>
                <div className="mt-2 flex gap-4 text-[12px] text-[#737373]">
                  <span>{cost?.leadsMtd ?? 0} leads MTD</span>
                  <span>{cost ? formatInr(cost.totalCostInr, 0) : "—"} cost</span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
