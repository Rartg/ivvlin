import { format } from "date-fns";
import Link from "next/link";
import { redirect } from "next/navigation";
import GlobalStats from "@/components/admin/GlobalStats";
import { createAdminDataClient, fetchAdminClients } from "@/lib/admin/clients-query";
import ClientCard from "@/components/admin/ClientCard";
import RecentActivityFeed from "@/components/admin/RecentActivityFeed";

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
  const dateSubtitle = format(now, "MMMM d, yyyy");

  const { count: totalClientsCount } = await supabase
    .from("clients")
    .select("id", { count: "exact", head: true });

  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTomorrow = new Date(now);
  startOfTomorrow.setHours(24, 0, 0, 0);

  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfToday.getDate() - 1);

  const { count: leadsTodayCount } = await supabase
    .from("leads")
    .select("id", { count: "exact", head: true })
    .gte("created_at", startOfToday.toISOString())
    .lt("created_at", startOfTomorrow.toISOString());

  const { count: leadsYesterdayCount } = await supabase
    .from("leads")
    .select("id", { count: "exact", head: true })
    .gte("created_at", startOfYesterday.toISOString())
    .lt("created_at", startOfToday.toISOString());

  const leadsDelta = (() => {
    const t = typeof leadsTodayCount === "number" ? leadsTodayCount : 0;
    const y = typeof leadsYesterdayCount === "number" ? leadsYesterdayCount : 0;
    if (y <= 0) return { text: "New today", kind: "up" as const };
    const pct = ((t - y) / y) * 100;
    const abs = Math.round(Math.abs(pct));
    if (pct >= 0) return { text: `↑ ${abs}% from yesterday`, kind: "up" as const };
    return { text: `↓ ${abs}% from yesterday`, kind: "down" as const };
  })();

  const { count: messagesTodayCount } = await supabase
    .from("activities")
    .select("id", { count: "exact", head: true })
    .gte("created_at", startOfToday.toISOString())
    .lt("created_at", startOfTomorrow.toISOString());

  const todayISODate = format(now, "yyyy-MM-dd");
  const { count: visitsTodayCount } = await supabase
    .from("visits")
    .select("id", { count: "exact", head: true })
    .eq("visit_date", todayISODate);

  const clients = await fetchAdminClients(supabase);
  const clientIds = clients.map((c) => c.id);

  const leadsTodayMini = new Map<string, number>();
  const hotLeadsMini = new Map<string, number>();
  const messagesMini = new Map<string, number>();

  if (clientIds.length) {
    const { data: leadsTodayRows } = await supabase
      .from("leads")
      .select("client_id, score")
      .in("client_id", clientIds)
      .gte("created_at", startOfToday.toISOString())
      .lt("created_at", startOfTomorrow.toISOString());

    for (const row of (leadsTodayRows ?? []) as Array<{ client_id: string | null; score: number | null }>) {
      if (!row.client_id) continue;
      leadsTodayMini.set(row.client_id, (leadsTodayMini.get(row.client_id) ?? 0) + 1);
    }

    const { data: hotLeadsRows } = await supabase
      .from("leads")
      .select("client_id")
      .in("client_id", clientIds)
      .gte("score", 70);

    for (const row of (hotLeadsRows ?? []) as Array<{ client_id: string | null }>) {
      if (!row.client_id) continue;
      hotLeadsMini.set(row.client_id, (hotLeadsMini.get(row.client_id) ?? 0) + 1);
    }

    const { data: messagesRows } = await supabase
      .from("activities")
      .select("client_id")
      .in("client_id", clientIds)
      .gte("created_at", startOfToday.toISOString())
      .lt("created_at", startOfTomorrow.toISOString());

    for (const row of (messagesRows ?? []) as Array<{ client_id: string | null }>) {
      if (!row.client_id) continue;
      messagesMini.set(row.client_id, (messagesMini.get(row.client_id) ?? 0) + 1);
    }
  }

  const activities = await supabase
    .from("activities")
    .select("id, created_at, type, channel, direction, clients(business_name), leads(name)")
    .order("created_at", { ascending: false })
    .limit(20);

  const activityTyped = (activities.data ?? []) as unknown as Array<{
    id: string;
    created_at: string;
    type: string | null;
    channel: string | null;
    direction: string | null;
    clients?: { business_name: string | null } | null;
    leads?: { name: string | null } | null;
  }>;

  const activityRows = activityTyped.map((a) => ({
    id: a.id,
    created_at: a.created_at,
    type: a.type,
    channel: a.channel,
    direction: a.direction,
    clientBusinessName: a.clients?.business_name ?? null,
    leadName: a.leads?.name ?? null,
  }));

  return (
    <div className="space-y-5 sm:space-y-8">
      <div>
        <h1 className="text-[22px] font-medium text-white">{greeting} — Admin</h1>
        <p className="mt-1 text-[13px] text-[#737373]">{dateSubtitle}</p>
      </div>

      <GlobalStats
        totalClients={typeof totalClientsCount === "number" ? totalClientsCount : 0}
        leadsToday={typeof leadsTodayCount === "number" ? leadsTodayCount : 0}
        leadsDeltaText={leadsDelta.text}
        messagesToday={typeof messagesTodayCount === "number" ? messagesTodayCount : 0}
        visitsToday={typeof visitsTodayCount === "number" ? visitsTodayCount : 0}
      />

      <div>
        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#555]">Your clients</div>
        <p className="mt-1 text-[12px] text-[#737373]">Select a client to open their live Vaani dashboard.</p>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {clients.map((c) => (
            <ClientCard
              key={c.id}
              client={c}
              leadsToday={leadsTodayMini.get(c.id) ?? 0}
              hotLeads={hotLeadsMini.get(c.id) ?? 0}
              messagesToday={messagesMini.get(c.id) ?? 0}
            />
          ))}

          <Link
            href="/admin/clients/new"
            className="flex cursor-pointer items-center justify-center rounded-xl border border-dashed border-[#333] bg-[#0D0D0D] p-6 transition-colors hover:border-violet-500/40"
          >
            <div className="flex flex-col items-center">
              <div className="text-3xl leading-none text-white">+</div>
              <div className="mt-3 text-[12px] font-medium text-[#737373]">Add Client</div>
            </div>
          </Link>
        </div>
      </div>

      <RecentActivityFeed items={activityRows} clients={clients} />
    </div>
  );
}
