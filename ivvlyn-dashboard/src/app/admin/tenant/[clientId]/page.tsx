import { notFound } from "next/navigation";
import LiveDashboardHome from "@/components/dashboard/LiveDashboardHome";
import { createAdminDataClient } from "@/lib/admin/clients-query";
import { rewriteLiveOverviewForAdmin } from "@/lib/dashboard/admin-tenant-links";
import { fetchLiveDashboardOverview } from "@/lib/dashboard/live-overview";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminTenantDashboardPage({
  params,
}: {
  params: Promise<{ clientId: string }>;
}) {
  const { clientId } = await params;
  const supabase = await createAdminDataClient();
  if (!supabase) notFound();

  const live = await fetchLiveDashboardOverview(supabase, clientId);
  const liveAdmin = rewriteLiveOverviewForAdmin(live, clientId);

  return <LiveDashboardHome live={liveAdmin} adminClientId={clientId} />;
}
