import { MONTHLY_LEAD_CREDIT_LIMIT } from "@/lib/dashboard/lead-credits-history";

/** Legacy tenants may still have 500 in DB before migration runs. */
export function resolveLeadCreditLimit(raw: number | null | undefined): number {
  if (typeof raw === "number" && raw > 0) {
    if (raw === 500) return MONTHLY_LEAD_CREDIT_LIMIT;
    return raw;
  }
  return MONTHLY_LEAD_CREDIT_LIMIT;
}
