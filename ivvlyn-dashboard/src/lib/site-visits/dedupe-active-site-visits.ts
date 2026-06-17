/** Active visit statuses — only one of these per lead should appear on the dashboard. */
const ACTIVE_STATUSES = new Set([
  "booked",
  "confirmed",
  "scheduled",
  "reminded",
  "rescheduled",
]);

function visitSortKey(row: { scheduled_at: string; rescheduled_at?: string | null; created_at: string }) {
  const primary = row.rescheduled_at?.trim() || row.scheduled_at;
  const t = new Date(primary).getTime();
  if (!Number.isNaN(t)) return t;
  return new Date(row.created_at).getTime();
}

function isActiveStatus(status: string | null | undefined): boolean {
  return ACTIVE_STATUSES.has(String(status ?? "").toLowerCase());
}

/**
 * When automation inserts a new row on reschedule instead of patching, show only the
 * canonical active visit per lead (latest schedule among active rows).
 */
export function dedupeActiveSiteVisits<
  T extends {
    id: string;
    lead_id: string;
    scheduled_at: string;
    status: string | null;
    rescheduled_at?: string | null;
    created_at: string;
  },
>(rows: T[]): T[] {
  const byLead = new Map<string, T[]>();
  for (const row of rows) {
    const list = byLead.get(row.lead_id) ?? [];
    list.push(row);
    byLead.set(row.lead_id, list);
  }

  const out: T[] = [];
  for (const group of byLead.values()) {
    if (group.length === 1) {
      out.push(group[0]!);
      continue;
    }

    const active = group.filter((r) => isActiveStatus(r.status));
    const pool = active.length > 0 ? active : group;
    const best = [...pool].sort((a, b) => {
      const createdDiff = new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      if (createdDiff !== 0) return createdDiff;
      return visitSortKey(b) - visitSortKey(a);
    })[0]!;
    out.push(best);
  }

  return out;
}
