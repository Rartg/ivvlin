export type RescheduleHistoryEntry = {
  from: string;
  to: string;
  at: string;
  source?: string | null;
};

export function parseRescheduleHistory(raw: unknown): RescheduleHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: RescheduleHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const from = String(o.from ?? "").trim();
    const to = String(o.to ?? "").trim();
    const at = String(o.at ?? "").trim();
    if (!from || !to || !at) continue;
    entries.push({
      from,
      to,
      at,
      source: o.source != null ? String(o.source) : null,
    });
  }
  return entries;
}

export function appendRescheduleHistory(
  existing: unknown,
  from: string,
  to: string,
  source = "dashboard",
): RescheduleHistoryEntry[] {
  const list = parseRescheduleHistory(existing);
  list.push({ from, to, at: new Date().toISOString(), source });
  return list;
}
