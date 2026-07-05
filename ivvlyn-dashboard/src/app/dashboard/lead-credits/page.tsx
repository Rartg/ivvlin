import { Suspense } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import DashboardRealtime from "@/components/dashboard/realtime/DashboardRealtime";
import LeadCreditsClient from "@/components/dashboard/lead-credits/LeadCreditsClient";
import { fetchLeadCreditsReport, parseMonthKey } from "@/lib/dashboard/lead-credits-history";

export default async function LeadCreditsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return (
      <div className="p-8 text-white">
        <h1 className="text-[20px] font-medium">Lead credits</h1>
        <p className="mt-2 text-[13px] text-[#737373]">Configure Supabase env vars to load credit history.</p>
      </div>
    );
  }

  const { data: authData } = await supabase.auth.getUser();
  const user = authData.user;
  if (!user) {
    return (
      <div className="p-8 text-white">
        <h1 className="text-[20px] font-medium">Lead credits</h1>
        <p className="mt-2 text-[13px] text-[#737373]">Please sign in again.</p>
      </div>
    );
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("client_id")
    .eq("id", user.id)
    .maybeSingle();

  const clientId = (profile as { client_id?: string | null } | null)?.client_id ?? null;
  if (!clientId) {
    return (
      <div className="p-8 text-white">
        <h1 className="text-[20px] font-medium">Lead credits</h1>
        <p className="mt-2 text-[13px] text-[#737373]">No client linked to this account.</p>
      </div>
    );
  }

  const resolved = searchParams ? await searchParams : undefined;
  const monthParam = typeof resolved?.month === "string" ? resolved.month : undefined;
  const report = await fetchLeadCreditsReport(supabase, clientId);
  const defaultPeriod =
    report.months.find((m) => m.isCurrentMonth)?.monthKey ?? report.months[0]?.monthKey ?? "";
  const initialMonthKey = parseMonthKey(monthParam, defaultPeriod);

  return (
    <>
      <DashboardRealtime clientId={clientId} />
      <div className="p-3 pt-2 text-white sm:p-8">
        <div className="mb-6 sm:mb-8">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-400/80">Subscription</p>
          <h1 className="mt-2 text-[20px] font-semibold tracking-tight sm:text-[24px]">Lead credits</h1>
          <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-[#a3a3a3]">
            {report.monthlyLimit} lead credits per billing period (resets on the 23rd) · {report.planName}
          </p>
        </div>
        <Suspense fallback={<div className="text-[13px] text-[#888]">Loading credits…</div>}>
          <LeadCreditsClient report={report} initialMonthKey={initialMonthKey} />
        </Suspense>
      </div>
    </>
  );
}
