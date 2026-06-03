export type RescheduleHistoryEntry = {
  from: string;
  to: string;
  at: string;
  source?: string | null;
};

export function parseRescheduleHistory(raw: unknown): RescheduleHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const o = item as Record<string, unknown>;
      const from = String(o.from ?? "").trim();
      const to = String(o.to ?? "").trim();
      const at = String(o.at ?? "").trim();
      if (!from || !to || !at) return null;
      return {
        from,
        to,
        at,
        source: o.source != null ? String(o.source) : null,
      } satisfies RescheduleHistoryEntry;
    })
    .filter((e): e is RescheduleHistoryEntry => e !== null);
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
