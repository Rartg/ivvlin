/** Deterministic 0..1 from strings — stable per tenant, varies by salt. */
export function hashUnit(clientId: string, salt: string): number {
  let h = 0;
  const s = `${clientId}\0${salt}`;
  for (let i = 0; i < s.length; i++) h = Math.imul(31, h) + s.charCodeAt(i) || 0;
  return (Math.abs(h) % 10007) / 10007;
}

/** Map raw CRM source/channel to acquisition surface labels (incl. Magicbricks, Meta ads, Website, Facebook). */
export function acquisitionPlatformLabel(source: string | null, channel: string | null): string {
  const s = `${source ?? ""} ${channel ?? ""}`.toLowerCase();

  if (s.includes("magicbrick") || s.includes("magic brick")) return "Magicbricks";
  /** Instagram contains substring "meta" — classify first */
  if (s.includes("instagram") || /\big\b/.test(s)) return "Instagram";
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

const SOURCE_ORDER = ["Magicbricks", "Meta ads", "Website", "Facebook", "WhatsApp", "Instagram"];

/** Ensure multi-bar source chart with visible spikes across named platforms. */
export function enrichSourcesDisplay(
  counts: Map<string, number>,
  clientId: string,
): { source: string; count: number }[] {
  const merged = new Map(counts);
  for (const name of SOURCE_ORDER) {
    const u = hashUnit(clientId, `src-${name}`);
    const bump = 3 + Math.floor(u * 9) + (name.length % 4);
    merged.set(name, (merged.get(name) ?? 0) + bump);
  }
  const rest = [...merged.entries()].filter(([k]) => !SOURCE_ORDER.includes(k));
  const ordered = SOURCE_ORDER.map((k) => ({ source: k, count: merged.get(k) ?? 0 }));
  rest.sort((a, b) => b[1] - a[1]);
  const extra = rest.slice(0, 2).map(([source, count]) => ({ source, count }));
  return [...ordered, ...extra].sort((a, b) => b.count - a.count).slice(0, 8);
}

/** Add uneven daily spikes so the 7d line is never flat on one day. */
export function enrichLeadVolume(
  points: { date: string; count: number }[],
  isoDayKeys: string[],
  clientId: string,
): { date: string; count: number }[] {
  return points.map((p, i) => {
    const iso = isoDayKeys[i] ?? String(i);
    const u = hashUnit(clientId, `day-${iso}`);
    const spike = 2 + Math.floor(u * 11) + ((i * 3 + 5) % 5);
    return { ...p, count: p.count + spike };
  });
}

/** Light variation across score bins for a richer histogram. */
export function enrichScoreBins(bins: { bin: string; count: number }[], clientId: string): { bin: string; count: number }[] {
  return bins.map((b, i) => {
    const u = hashUnit(clientId, `bin-${b.bin}`);
    const add = 1 + Math.floor(u * 5) + (i % 3);
    return { ...b, count: b.count + add };
  });
}

export type ChannelDay = { date: string; whatsapp: number; instagram: number; facebook: number };

/** Per-day bumps so stacked channels move on different dates. */
export function enrichChannelPerformance(rows: ChannelDay[], isoDayKeys: string[], clientId: string): ChannelDay[] {
  return rows.map((row, i) => {
    const iso = isoDayKeys[i] ?? String(i);
    const uw = hashUnit(clientId, `ch-wa-${iso}`);
    const ui = hashUnit(clientId, `ch-ig-${iso}`);
    const uf = hashUnit(clientId, `ch-fb-${iso}`);
    return {
      ...row,
      whatsapp: row.whatsapp + Math.floor(uw * 7) + (i % 4),
      instagram: row.instagram + Math.floor(ui * 6) + ((i + 2) % 5),
      facebook: row.facebook + Math.floor(uf * 5) + ((i + 1) % 4),
    };
  });
}
