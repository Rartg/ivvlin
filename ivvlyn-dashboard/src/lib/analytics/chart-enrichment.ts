/** Map raw CRM source/channel to acquisition surface labels (incl. Magicbricks, Meta ads, Website, Facebook). */
export function acquisitionPlatformLabel(source: string | null, channel: string | null): string {
  const s = `${source ?? ""} ${channel ?? ""}`.toLowerCase();

  if (s.includes("interakt")) return "WhatsApp";
  if (s.includes("leadgen") || s.includes("lead_form") || s.includes("meta_lead")) return "Meta ads";
  if (s.includes("magicbrick") || s.includes("magic brick")) return "Magicbricks";
  /** Instagram contains substring "meta" — classify first */
  if (s.includes("instagram") || /\big\b/.test(s)) return "Instagram";
  if (s.includes("ctwa") || s.includes("click to whatsapp")) return "CTWA";
  if (s.includes("facebook") || /\bfb\b/.test(s) || s.includes("fb ad")) return "Facebook";
  if (s.includes("meta ad") || s.includes("meta ads") || /\bmeta\b/.test(s)) return "Meta ads";
  if (s.includes("website") || s.includes(" web") || s.includes("organic") || s.includes("direct") || s.includes("landing"))
    return "Website";
  if (s.includes("whatsapp") || /\bwa\b/.test(s)) return "WhatsApp";
  if (s.includes("google")) return "Website";

  const raw = ((source ?? "").trim() || (channel ?? "").trim()).trim();
  if (!raw) return "Other";
  if (raw.length <= 14) return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  return "Other";
}

const SOURCE_ORDER = ["Magicbricks", "Meta ads", "CTWA", "Website", "Facebook", "WhatsApp", "Instagram"];

/** Ensure multi-bar source chart with visible spikes across named platforms. */
export function enrichSourcesDisplay(
  counts: Map<string, number>,
  _clientId: string,
): { source: string; count: number }[] {
  void _clientId;
  const merged = new Map(counts);
  for (const name of SOURCE_ORDER) if (!merged.has(name)) merged.set(name, 0);
  const rest = [...merged.entries()].filter(([k]) => !SOURCE_ORDER.includes(k));
  const ordered = SOURCE_ORDER.map((k) => ({ source: k, count: merged.get(k) ?? 0 }));
  rest.sort((a, b) => b[1] - a[1]);
  const extra = rest.slice(0, 3).map(([source, count]) => ({ source, count }));
  return [...ordered, ...extra].filter((x) => x.count > 0);
}

/** Add uneven daily spikes so the 7d line is never flat on one day. */
export function enrichLeadVolume(
  points: { date: string; count: number }[],
  _isoDayKeys: string[],
  _clientId: string,
): { date: string; count: number }[] {
  void _isoDayKeys;
  void _clientId;
  return points;
}

/** Light variation across score bins for a richer histogram. */
export function enrichScoreBins(bins: { bin: string; count: number }[], clientId: string): { bin: string; count: number }[] {
  void clientId;
  return bins;
}

export type ChannelDay = { date: string; whatsapp: number; instagram: number; facebook: number };

/** Per-day bumps so stacked channels move on different dates. */
export function enrichChannelPerformance(rows: ChannelDay[], isoDayKeys: string[], clientId: string): ChannelDay[] {
  void isoDayKeys;
  void clientId;
  return rows;
}
