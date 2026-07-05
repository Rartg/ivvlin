import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireClientAuth } from "@/lib/auth/requireClientAuth";
import LeadReportsClient from "@/components/dashboard/reports/LeadReportsClient";
import { fetchLeadReports } from "@/lib/dashboard/lead-reports";

export default async function ReportsPage() {
  const auth = await requireClientAuth();
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return <div className="p-8 text-[#0A0A0A]">Configure Supabase to load reports.</div>;
  }

  const data = await fetchLeadReports(supabase, auth.clientId);

  return (
    <div className="min-h-full bg-[#FAFAF8] p-4 sm:p-8">
      <div className="mb-6">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#888888]">Performance</p>
        <h1 className="mt-2 text-[22px] font-semibold text-[#0A0A0A]">Lead reports</h1>
        <p className="mt-2 text-[13px] text-[#555555]">
          {data.currentPeriodLabel} · {data.monthlyLimit} credits/month · resets {data.nextResetLabel}
        </p>
      </div>
      <LeadReportsClient data={data} />
    </div>
  );
}
