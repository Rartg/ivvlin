import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireClientAuth } from "@/lib/auth/requireClientAuth";
import LeadReportsClient from "@/components/dashboard/reports/LeadReportsClient";
import ReportsPageIntro from "@/components/dashboard/reports/ReportsPageIntro";
import { fetchLeadReports } from "@/lib/dashboard/lead-reports";

export default async function ReportsPage() {
  const auth = await requireClientAuth();
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return <div className="p-8 text-[#fafafa]">Configure Supabase to load reports.</div>;
  }

  const data = await fetchLeadReports(supabase, auth.clientId);

  return (
    <div className="space-y-6">
      <ReportsPageIntro
        billingLabel={data.currentBillingMonthLabel ?? data.currentPeriodLabel}
        monthlyLimit={data.monthlyLimit}
        nextResetLabel={data.nextResetLabel}
      />
      <LeadReportsClient data={data} />
    </div>
  );
}
