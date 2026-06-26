import { requireClientAuth } from "@/lib/auth/requireClientAuth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchLiveDashboardOverview } from "@/lib/dashboard/live-overview";
import LiveDashboardHome from "@/components/dashboard/LiveDashboardHome";

export default async function ClientHomePage() {
  const auth = await requireClientAuth();
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return (
      <div className="p-8 text-white">
        <h1 className="text-[20px] font-medium">Dashboard</h1>
        <p className="mt-2 text-[13px] text-[#737373]">Sign in to load your live workspace data.</p>
      </div>
    );
  }

  const live = await fetchLiveDashboardOverview(supabase, auth.clientId);

  return <LiveDashboardHome live={live} />;
}
