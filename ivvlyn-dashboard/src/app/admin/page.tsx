import Link from "next/link";
import { format } from "date-fns";
import { redirect } from "next/navigation";
import AdminFinancialStats from "@/components/admin/AdminFinancialStats";
import AdminClientCostTable from "@/components/admin/AdminClientCostTable";
import { createAdminDataClient, fetchAdminClients } from "@/lib/admin/clients-query";
import ClientCard from "@/components/admin/ClientCard";
import RecentActivityFeed from "@/components/admin/RecentActivityFeed";
import { fetchPlatformOverview, formatInr } from "@/lib/admin/platform-overview";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminHomePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = searchParams ? await searchParams : undefined;
  const clientId = resolved?.clientId;
  const activeClientId = typeof clientId === "string" && clientId.length ? clientId : null;

  const supabase = await createAdminDataClient();
  if (!supabase) {
    return (
      <div className="space-y-4">
        <h1 className="text-[22px] font-medium text-white">Admin</h1>
        <p className="text-[13px] text-[#737373]">Configure Supabase env vars to load real analytics.</p>
      </div>
    );
  }

  if (activeClientId) {
    redirect(`/admin/tenant/${encodeURIComponent(activeClientId)}`);
  }

  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const [overview, clients] = await Promise.all([fetchPlatformOverview(supabase), fetchAdminClients(supabase)]);
  const costByClientId = new Map(overview.clients.map((c) => [c.clientId, c]));

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-violet-400/90">IVVLIN Admin</p>
          <h1 className="mt-2 text-[26px] font-semibold tracking-tight text-white sm:text-[28px]">{greeting}</h1>
          <p className="mt-1 text-[13px] text-[#737373]">
            {format(now, "EEEE, MMMM d, yyyy")} · {overview.monthLabel} usage
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/credits"
            className="rounded-lg border border-[#252525] bg-[#111] px-4 py-2 text-[12px] font-medium text-white transition-colors hover:border-violet-500/40"
          >
            Credits & margin
          </Link>
          <Link
            href="/admin/clients/new"
            className="rounded-lg bg-white px-4 py-2 text-[12px] font-medium text-black transition-colors hover:bg-[#f3f4f6]"
          >
            + Add client
          </Link>
        </div>
      </div>

      <section className="rounded-xl border border-[#1A1A1A] bg-gradient-to-br from-[#111] to-[#0a0a0a] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#555]">Platform snapshot</div>
            <p className="mt-1 text-[13px] text-[#9ca3af]">
              {overview.totals.claudeCalls.toLocaleString("en-IN")} Claude calls ·{" "}
              {overview.totals.tokens.toLocaleString("en-IN")} tokens · {clients.length} active tenants
            </p>
          </div>
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-wider text-[#555]">Avg cost / lead</div>
            <div className="text-[22px] font-light text-sky-300">
              {overview.totals.leadsMtd > 0 ? formatInr(overview.totals.costPerLeadInr) : "—"}
            </div>
          </div>
        </div>
      </section>

      <AdminFinancialStats stats={overview.stats} />

      <AdminClientCostTable clients={overview.clients} monthLabel={overview.monthLabel} />

      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#555]">Your clients</div>
            <p className="mt-1 text-[12px] text-[#737373]">Open any tenant dashboard to monitor Vaani live.</p>
          </div>
          <Link href="/admin/clients" className="text-[12px] font-medium text-violet-300 hover:text-violet-200">
            Manage all →
          </Link>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {clients.map((c) => {
            const cost = costByClientId.get(c.id);
            return (
              <ClientCard
                key={c.id}
                client={c}
                leadsToday={cost?.leadsToday ?? 0}
                hotLeads={cost?.hotLeads ?? 0}
                messagesToday={cost?.messagesToday ?? 0}
                totalCostInr={cost?.totalCostInr}
                costPerLeadInr={cost?.costPerLeadInr}
                marginInr={cost?.marginInr}
                leadCreditPct={cost?.leadCreditPct}
              />
            );
          })}

          <Link
            href="/admin/clients/new"
            className="flex min-h-[280px] cursor-pointer items-center justify-center rounded-xl border border-dashed border-[#333] bg-[#0D0D0D] p-6 transition-colors hover:border-violet-500/40"
          >
            <div className="flex flex-col items-center">
              <div className="text-3xl leading-none text-white">+</div>
              <div className="mt-3 text-[12px] font-medium text-[#737373]">Add Client</div>
            </div>
          </Link>
        </div>
      </div>

      <RecentActivityFeed items={overview.activities} clients={clients} />
    </div>
  );
}
