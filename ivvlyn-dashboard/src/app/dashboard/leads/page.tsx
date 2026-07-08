import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireClientAuth } from "@/lib/auth/requireClientAuth";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import type { Lead } from "@/lib/types";
import LeadsClient from "@/components/dashboard/leads/LeadsClient";
import { mapDbLeadRowToLead } from "@/lib/leads/map-db-lead";
import { filterBillableLeads } from "@/lib/leads/broker-form-lead";
import {
  classifyLeadBucket,
  leadIsCold,
  leadIsHot,
  leadIsWarm,
  parseLeadsFilterParam,
  type LeadsFilterParam,
} from "@/lib/dashboard/pipeline-buckets";

export default async function LeadsPage({
  searchParams,
}: {
  searchParams?: Promise<{ bucket?: string; filter?: string }>;
}) {
  const auth = await requireClientAuth();
  const clientId = auth.clientId;

  const db = createServiceRoleClient() ?? (await createSupabaseServerClient());
  if (!db) {
    return (
      <div className="p-8 text-white">
        <div className="text-[22px] font-medium">Leads</div>
        <div className="mt-2 text-[13px] text-[#737373]">Configure Supabase env vars to load real data.</div>
      </div>
    );
  }

  const [{ data: visitRows }, { data: leadsRows }] = await Promise.all([
    db.from("site_visits").select("lead_id").eq("client_id", clientId).limit(5000),
    db
      .from("leads")
      .select(
        "id, lead_id, name, phone, email, score, status, stage, channel, primary_source, sources, created_at, last_contact_at, last_reply_at, bhk_preference, location_preference, budget, property_interest, primary_project_name, mode, assigned_to, next_follow_up, message, preferred_lang, follow_up_step, follow_up_paused, dnd, instagram_psid",
      )
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .limit(2000),
  ]);

  const siteVisitLeadIds = new Set<string>();
  for (const v of visitRows ?? []) {
    const id = (v as { lead_id?: string | null }).lead_id;
    if (id) siteVisitLeadIds.add(id);
  }

  const leads = filterBillableLeads((leadsRows ?? []) as Array<Record<string, unknown>>).map((r) => {
    const row = r as Record<string, unknown>;
    return mapDbLeadRowToLead(row, clientId) as Lead;
  });

  const bucketCounts = leads.reduce(
    (acc, lead) => {
      acc[classifyLeadBucket(lead, siteVisitLeadIds)] += 1;
      return acc;
    },
    { new: 0, qualified: 0, warm: 0, hot: 0, site_visit: 0, closed: 0 },
  );

  const counts = {
    all: leads.length,
    hot: leads.filter(leadIsHot).length,
    warm: leads.filter(leadIsWarm).length,
    cold: leads.filter(leadIsCold).length,
    site_visit: bucketCounts.site_visit,
    lost: leads.filter((l) => String(l.status ?? "").toLowerCase() === "lost").length,
    new: bucketCounts.new,
    qualified: bucketCounts.qualified,
    closed: bucketCounts.closed,
  };

  const resolved = searchParams ? await searchParams : undefined;
  const initialBucket = ((): LeadsFilterParam => {
    const fromFilter = parseLeadsFilterParam(resolved?.filter);
    if (fromFilter) return fromFilter;
    const fromBucket = parseLeadsFilterParam(resolved?.bucket);
    if (fromBucket) return fromBucket;
    return "all";
  })();

  return (
    <LeadsClient
      leads={leads}
      siteVisitLeadIds={[...siteVisitLeadIds]}
      initialBucket={initialBucket}
      counts={counts}
    />
  );
}
