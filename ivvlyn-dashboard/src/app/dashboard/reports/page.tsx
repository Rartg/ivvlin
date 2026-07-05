import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireClientAuth } from "@/lib/auth/requireClientAuth";
import LeadReportsClient from "@/components/dashboard/reports/LeadReportsClient";
import { fetchLeadReports } from "@/lib/dashboard/lead-reports";

export default async function ReportsPage() {
  const auth = await requireClientAuth();
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return <div className="p-8 text-white">Configure Supabase to load reports.</div>;
  }

  const data = await fetchLeadReports(supabase, auth.clientId);

  return (
    <div className="p-3 pt-2 text-white sm:p-8">
      <div className="mb-6">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-400/80">Performance</p>
        <h1 className="mt-2 text-[20px] font-semibold tracking-tight sm:text-[24px]">Lead reports</h1>
        <p className="mt-2 text-[13px] text-[#a3a3a3]">
          {data.currentBillingMonthLabel ?? data.currentPeriodLabel} · {data.monthlyLimit} credits/month · resets{" "}
          {data.nextResetLabel}
        </p>
      </div>
      <LeadReportsClient data={data} />
    </div>
  );
}
