import { resolveLeadCreditLimit } from "@/lib/dashboard/credit-limit";

/** Sold price per lead credit in the standard SSP package (200 × ₹100 = ₹20,000). */
export const INR_PER_LEAD_CREDIT = 100;

export type ClientBillingInput = {
  lead_credit_limit?: number | null;
  plan_revenue_inr?: number | null;
};

/**
 * Contract revenue for the client's lead-credit package.
 * Prefer explicit `plan_revenue_inr`; else credits × ₹100/credit.
 */
export function clientPlanRevenueINR(client: ClientBillingInput): number {
  const explicit = Number(client.plan_revenue_inr ?? 0);
  if (explicit > 0) return explicit;
  const credits = resolveLeadCreditLimit(client.lead_credit_limit);
  return credits * INR_PER_LEAD_CREDIT;
}

export function revenuePerCreditINR(client: ClientBillingInput): number {
  const credits = resolveLeadCreditLimit(client.lead_credit_limit);
  const revenue = clientPlanRevenueINR(client);
  return credits > 0 ? revenue / credits : INR_PER_LEAD_CREDIT;
}

export const BILLING_LABELS = {
  mtd: "MTD (Month To Date)",
  platformCost: "Platform cost",
  clientRevenue: "Client revenue",
  margin: "Margin",
  costPerLead: "Cost per lead",
} as const;

export const BILLING_HELP = {
  mtd: "Counts from the 1st of the selected month through today — not the full billing contract lifetime.",
  platformCost:
    "What IVVLIN pays to run Vaani: Claude API (tokens), WhatsApp message units, and SMS. This is your cost, not what the client paid you.",
  clientRevenue:
    "What the client paid for their lead-credit package (e.g. 200 credits sold at ₹20,000). Stored as plan_revenue_inr or credits × ₹100.",
  margin: "Client revenue minus platform cost for the selected period. Positive = you keep the difference after AI/messaging spend.",
  costPerLead: "Platform cost divided by leads captured in the period. Lower is better.",
  allTime: "Totals since Vaani went live for this tenant (all rows in credit_logs), independent of the monthly view.",
} as const;
