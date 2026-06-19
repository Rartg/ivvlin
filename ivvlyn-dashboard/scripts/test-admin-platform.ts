/**
 * Smoke tests for admin platform cost helpers.
 * Run: npx tsx scripts/test-admin-platform.ts
 */
import assert from "node:assert/strict";
import { clientPlanRevenueINR, INR_PER_LEAD_CREDIT } from "../src/lib/admin/client-billing";
import {
  CLAUDE_COST_PER_TOKEN_INR,
  estimateClaudeCostInr,
  formatInr,
  planPriceINR,
  WA_COST_PER_MESSAGE_INR,
} from "../src/lib/admin/platform-overview";

assert.equal(clientPlanRevenueINR({ lead_credit_limit: 200 }), 20000);
assert.equal(clientPlanRevenueINR({ plan_revenue_inr: 25000, lead_credit_limit: 200 }), 25000);
assert.equal(INR_PER_LEAD_CREDIT, 100);

assert.equal(planPriceINR("starter"), 19999);
assert.equal(planPriceINR("growth"), 39999);
assert.equal(planPriceINR("enterprise"), 79999);
assert.equal(planPriceINR(null), 20000);

assert.equal(estimateClaudeCostInr(1000), 1000 * CLAUDE_COST_PER_TOKEN_INR);
assert.ok(formatInr(1234.5).includes("₹"));

const sampleLeadCost = estimateClaudeCostInr(5000) + 10 * WA_COST_PER_MESSAGE_INR;
assert.ok(sampleLeadCost > 0);

console.log("admin platform helpers: ok");
