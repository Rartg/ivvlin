import { Suspense } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import type { Lead } from "@/lib/types";
import LeadsClient from "@/components/dashboard/leads/LeadsClient";
import DashboardRealtime from "@/components/dashboard/realtime/DashboardRealtime";
import { mapDbLeadRowToLead } from "@/lib/leads/map-db-lead";
import {
  classifyLeadBucket,
  countLeadsByBucket,
  parseLeadsBucketParam,
  type PipelineBucket,
} from "@/lib/dashboard/pipeline-buckets";

type LeadsFilterKey = PipelineBucket | "all" | "cold";

export const dynamic = "force-dynamic";

export default async function LeadsPage({
  searchParams,
}: {
  searchParams?: Promise<{ bucket?: string; filter?: string }>;
}) {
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

  const db = createServiceRoleClient() ?? supabase;

  const [{ data: leadsRows }, { data: visitRows }] = await Promise.all([
    db
      .from("leads")
      .select(
        "id, lead_id, name, phone, email, score, status, stage, channel, primary_source, sources, created_at, last_contact_at, last_reply_at, bhk_preference, location_preference, budget, property_interest, mode, assigned_to, next_follow_up, message, preferred_lang, follow_up_step, follow_up_paused, dnd, instagram_psid",
      )
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .limit(500),
    db.from("site_visits").select("lead_id").eq("client_id", clientId).limit(5000),
  ]);

  const siteVisitLeadIds = new Set<string>();
  for (const v of visitRows ?? []) {
    const id = (v as { lead_id?: string | null }).lead_id;
    if (id) siteVisitLeadIds.add(id);
  }

  const leads = (leadsRows ?? []).map((r) => mapDbLeadRowToLead(r as Record<string, unknown>, clientId)) as Lead[];

  const bucketCounts = countLeadsByBucket(leads, siteVisitLeadIds);

  const hotCount = bucketCounts.hot;
  const warmCount = bucketCounts.warm;
  const coldCount = leads.filter(
    (l) => l.status === "cold" || (typeof l.score === "number" && l.score < 50 && classifyLeadBucket(l, siteVisitLeadIds) === "new"),
  ).length;

  const resolved = searchParams ? await searchParams : undefined;
  const initialBucket = ((): LeadsFilterKey => {
    if (resolved?.filter?.trim().toLowerCase() === "cold") return "cold";
    const fromBucket = parseLeadsBucketParam(resolved?.bucket);
    if (fromBucket) return fromBucket;
    const fromFilter = parseLeadsBucketParam(resolved?.filter);
    if (fromFilter) return fromFilter;
    return "all";
  })();

  return (
    <>
      <DashboardRealtime clientId={clientId} />
      <Suspense fallback={<div className="p-8 text-white">Loading leads…</div>}>
        <LeadsClient
          leads={leads}
          siteVisitLeadIds={[...siteVisitLeadIds]}
          initialBucket={initialBucket}
          counts={{
            all: leads.length,
            hot: hotCount,
            warm: warmCount,
            cold: coldCount,
            site_visit: bucketCounts.site_visit,
            lost: leads.filter((l) => l.status === "lost").length,
            new: bucketCounts.new,
            qualified: bucketCounts.qualified,
            closed: bucketCounts.closed,
          }}
        />
      </Suspense>
    </>
  );
}
