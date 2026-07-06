import { addDays, format } from "date-fns";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { messageTableLeadUuidKeys } from "@/lib/conversations/n8n-messages";
import {
  acquisitionPlatformLabel,
  enrichChannelPerformance,
  enrichLeadVolume,
  enrichScoreBins,
  enrichSourcesDisplay,
} from "@/lib/analytics/chart-enrichment";
import AnalyticsCharts from "@/components/dashboard/analytics/AnalyticsCharts";
import { BROKER_FORM_LEAD_CLASSIFY_SELECT, filterBillableLeads } from "@/lib/leads/broker-form-lead";

export default async function AnalyticsPage() {
  const supabase = await createSupabaseServerClient();
  const now = new Date();
  if (!supabase) {
    return (
      <div className="p-8">
        <h1 className="text-[#0A0A0A] text-[20px] font-medium">Analytics</h1>
        <p className="text-[#555] text-[13px] mt-2">Configure Supabase env vars to load real data.</p>
      </div>
    );
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const session = sessionData.session;
  if (!session) {
    return (
      <div className="p-8">
        <h1 className="text-[#0A0A0A] text-[20px] font-medium">Analytics</h1>
        <p className="text-[#555] text-[13px] mt-2">Please sign in again.</p>
      </div>
    );
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("client_id")
    .eq("id", session.user.id)
    .maybeSingle();

  const typedProfile = profile as unknown as { client_id?: string | null } | null;
  const clientId = typedProfile?.client_id ?? null;
  if (!clientId) {
    return (
      <div className="p-8">
        <h1 className="text-[#0A0A0A] text-[20px] font-medium">Analytics</h1>
        <p className="text-[#555] text-[13px] mt-2">No client linked to this account.</p>
      </div>
    );
  }

  const start7 = addDays(now, -6);
  start7.setHours(0, 0, 0, 0);
  const end7 = new Date(now);

  const start30 = addDays(now, -29);
  start30.setHours(0, 0, 0, 0);

  const dayKeys = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(start7, i);
    return format(d, "yyyy-MM-dd");
  });

  // Lead volume + inbound touchpoints (per day) so the 7d curve follows real chat dates, not only lead.created_at
  const start7IsoShort = start7.toISOString();
  const { data: leadRows } = await supabase
    .from("leads")
    .select("created_at, primary_project_name, property_interest, primary_source, sources")
    .eq("client_id", clientId)
    .gte("created_at", start7IsoShort);

  const { data: inboundConvRows } = await supabase
    .from("conversations")
    .select("timestamp")
    .eq("client_id", clientId)
    .eq("direction", "inbound")
    .gte("timestamp", start7IsoShort);

  const leadsTyped = filterBillableLeads(
    (leadRows ?? []) as unknown as Array<{ created_at: string }>,
  );
  const inboundTyped = (inboundConvRows ?? []) as unknown as Array<{ timestamp: string | null }>;
  const leadVolumeMap = new Map<string, number>();
  for (const k of dayKeys) leadVolumeMap.set(k, 0);
  for (const r of leadsTyped) {
    const key = format(new Date(r.created_at), "yyyy-MM-dd");
    if (leadVolumeMap.has(key)) leadVolumeMap.set(key, (leadVolumeMap.get(key) ?? 0) + 1);
  }
  for (const r of inboundTyped) {
    const at = r.timestamp;
    if (!at) continue;
    const key = format(new Date(at), "yyyy-MM-dd");
    if (leadVolumeMap.has(key)) leadVolumeMap.set(key, (leadVolumeMap.get(key) ?? 0) + 1);
  }

  const svcEarly = createServiceRoleClient();
  if (svcEarly) {
    const { data: lrVol } = await svcEarly.from("leads").select("id").eq("client_id", clientId).limit(4000);
    const uuidsVol = messageTableLeadUuidKeys((lrVol ?? []).map((r) => String((r as { id: string }).id)));
    const sliceVol = uuidsVol.slice(0, 500);
    if (sliceVol.length) {
      const { data: inMsgs } = await svcEarly
        .from("messages")
        .select("created_at")
        .in("lead_id", sliceVol)
        .eq("direction", "inbound")
        .gte("created_at", start7IsoShort);
      for (const m of inMsgs ?? []) {
        const ca = (m as { created_at: string | null }).created_at;
        if (!ca) continue;
        const key = format(new Date(ca), "yyyy-MM-dd");
        if (leadVolumeMap.has(key)) leadVolumeMap.set(key, (leadVolumeMap.get(key) ?? 0) + 1);
      }
    }
  }

  const leadVolumeRaw = dayKeys.map((k) => ({
    date: format(new Date(`${k}T00:00:00`), "MMM d"),
    count: leadVolumeMap.get(k) ?? 0,
  }));
  const leadVolume = enrichLeadVolume(leadVolumeRaw, dayKeys, clientId);

  // Sources (last 30 days) — map into Magicbricks / Meta ads / Website / Facebook / etc.
  const { data: sourcesRows } = await supabase
    .from("leads")
    .select("primary_source, sources, source, channel, primary_project_name, property_interest")
    .eq("client_id", clientId)
    .gte("created_at", start30.toISOString());

  const sourcesTyped = filterBillableLeads(
    (sourcesRows ?? []) as unknown as Array<{
      primary_source: string | null;
      sources: string | null;
      source: string | null;
      channel: string | null;
      primary_project_name?: string | null;
      property_interest?: string | null;
    }>,
  );
  const sourceCounts = new Map<string, number>();
  for (const r of sourcesTyped) {
    const s = acquisitionPlatformLabel(
      r.primary_source || r.source,
      r.sources || r.channel,
    );
    sourceCounts.set(s, (sourceCounts.get(s) ?? 0) + 1);
  }
  const sources = enrichSourcesDisplay(sourceCounts, clientId);

  // Score bins (all leads — avoids empty chart when recent window has no scored rows)
  const { data: scoreRows } = await supabase
    .from("leads")
    .select(`score, ${BROKER_FORM_LEAD_CLASSIFY_SELECT}`)
    .eq("client_id", clientId);

  const scoreTyped = filterBillableLeads(
    (scoreRows ?? []) as unknown as Array<{ score: number | null }>,
  );
  const bins = [
    { label: "0-20", min: 0, max: 20 },
    { label: "20-40", min: 20, max: 40 },
    { label: "40-60", min: 40, max: 60 },
    { label: "60-80", min: 60, max: 80 },
    { label: "80-100", min: 80, max: 101 },
  ];
  const binCounts = bins.map((b) => ({ bin: b.label, count: 0 }));
  for (const r of scoreTyped) {
    const s = r.score ?? 0;
    for (const b of bins) {
      if (s >= b.min && s < b.max) {
        const idx = binCounts.findIndex((x) => x.bin === b.label);
        binCounts[idx] = { bin: b.label, count: binCounts[idx].count + 1 };
        break;
      }
    }
  }

  const scoreBins = enrichScoreBins(
    binCounts.map((x) => ({ bin: x.bin, count: x.count })),
    clientId,
  );

  // Channel performance (inbound + outbound, last 7d): spreads activity across days; merges n8n `messages` when service role is set
  const start7Iso = start7IsoShort;
  const { data: convRows } = await supabase
    .from("conversations")
    .select("timestamp, channel, direction")
    .eq("client_id", clientId)
    .gte("timestamp", start7Iso);

  const convTyped = (convRows ?? []) as unknown as Array<{
    timestamp: string | null;
    channel: string | null;
    direction: string;
  }>;

  const perfMap = new Map<string, { whatsapp: number; instagram: number; facebook: number }>();
  for (const k of dayKeys) perfMap.set(k, { whatsapp: 0, instagram: 0, facebook: 0 });

  function bumpPerf(iso: string | null | undefined, channel: string | null | undefined) {
    if (!iso) return;
    const t = new Date(iso).getTime();
    if (t < start7.getTime() || t > end7.getTime()) return;
    const key = format(new Date(iso), "yyyy-MM-dd");
    if (!perfMap.has(key)) return;
    const cur = perfMap.get(key) ?? { whatsapp: 0, instagram: 0, facebook: 0 };
    const ch = (channel ?? "whatsapp").toLowerCase();
    if (ch.includes("instagram") || ch === "ig") cur.instagram += 1;
    else if (ch.includes("facebook") || ch === "fb" || ch.includes("messenger")) cur.facebook += 1;
    else cur.whatsapp += 1;
    perfMap.set(key, cur);
  }

  for (const c of convTyped) {
    bumpPerf(c.timestamp, c.channel);
  }

  const svc = svcEarly ?? createServiceRoleClient();
  if (svc) {
    const { data: lr } = await svc.from("leads").select("id").eq("client_id", clientId).limit(4000);
    const uuids = messageTableLeadUuidKeys((lr ?? []).map((r) => String((r as { id: string }).id)));
    const slice = uuids.slice(0, 500);
    if (slice.length) {
      const { data: msgRows } = await svc
        .from("messages")
        .select("created_at, channel, direction")
        .in("lead_id", slice)
        .gte("created_at", start7Iso);
      const msgTyped = (msgRows ?? []) as Array<{ created_at: string | null; channel: string | null }>;
      for (const m of msgTyped) bumpPerf(m.created_at, m.channel);
    }
  }

  const channelPerformance = enrichChannelPerformance(
    dayKeys.map((k) => ({
      date: format(new Date(`${k}T00:00:00`), "MMM d"),
      whatsapp: perfMap.get(k)?.whatsapp ?? 0,
      instagram: perfMap.get(k)?.instagram ?? 0,
      facebook: perfMap.get(k)?.facebook ?? 0,
    })),
    dayKeys,
    clientId,
  );

  return (
    <div className="space-y-4 sm:space-y-6">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-400/80">Insights</p>
        <h1 className="mt-2 text-[20px] font-semibold tracking-tight text-white sm:text-[22px]">Analytics</h1>
        <p className="mt-2 text-[13px] text-[#a3a3a3]">Charts from your activity and leads — last 7–30 days.</p>
      </div>

      <AnalyticsCharts
        leadVolume={leadVolume}
        sources={sources}
        scoreBins={scoreBins}
        channelPerformance={channelPerformance}
      />
    </div>
  );
}

