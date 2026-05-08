import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Lead } from "@/lib/types";
import LeadsClient from "@/components/dashboard/leads/LeadsClient";
import DashboardRealtime from "@/components/dashboard/realtime/DashboardRealtime";
import { mapDbLeadRowToLead } from "@/lib/leads/map-db-lead";

export default async function LeadsPage() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return (
      <div className="p-8 text-white">
        <div className="text-[22px] font-medium">Leads</div>
        <div className="mt-2 text-[13px] text-[#737373]">Configure Supabase env vars to load real data.</div>
      </div>
    );
  }

  const { data: authData } = await supabase.auth.getUser();
  const user = authData.user;
  if (!user) {
    return (
      <div className="p-8 text-white">
        <div className="text-[22px] font-medium">Leads</div>
        <div className="mt-2 text-[13px] text-[#737373]">Please sign in again.</div>
      </div>
    );
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("client_id")
    .eq("id", user.id)
    .maybeSingle();

  const typedProfile = profile as unknown as { client_id?: string | null } | null;
  const clientId = typedProfile?.client_id ?? null;
  if (!clientId) {
    return (
      <div className="p-8 text-white">
        <div className="text-[22px] font-medium">Leads</div>
        <div className="mt-2 text-[13px] text-[#737373]">No client linked to this account.</div>
      </div>
    );
  }

  const { data: leadsRows } = await supabase
    .from("leads")
    .select(
      "id, lead_id, name, phone, email, score, status, stage, channel, primary_source, sources, created_at, last_contact_at, last_reply_at, bhk_preference, location_preference, budget, property_interest, mode, assigned_to, next_follow_up, message, preferred_lang, follow_up_step, follow_up_paused, dnd, instagram_psid"
    )
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(500);

  const leads = (leadsRows ?? []).map((r) => mapDbLeadRowToLead(r as Record<string, unknown>, clientId)) as Lead[];

  // Pre-calc counts for tabs.
  const hotCount = leads.filter((l) => l.status === "hot" || (typeof l.score === "number" && l.score >= 70)).length;
  const warmCount = leads.filter(
    (l) =>
      l.status === "warm" ||
      (typeof l.score === "number" && l.score >= 50 && l.score < 70)
  ).length;
  const coldCount = leads.filter(
    (l) => l.status === "cold" || (typeof l.score === "number" && l.score < 50)
  ).length;
  const lostCount = leads.filter((l) => l.status === "lost").length;

  return (
    <>
      <DashboardRealtime clientId={clientId} />
      <div className="hidden border-b border-white/[0.06] px-4 pb-4 pt-2 text-white sm:px-8 sm:pb-6 md:block">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-400/80">Pipeline</p>
        <h1 className="mt-2 text-[24px] font-semibold tracking-tight">Leads</h1>
        <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-[#a3a3a3]">
          {leads.length} leads synced for your workspace — filter by temperature, channel, and recency.
        </p>
      </div>
      <LeadsClient
        leads={leads}
        counts={{ all: leads.length, hot: hotCount, warm: warmCount, cold: coldCount, lost: lostCount }}
      />
    </>
  );
}

