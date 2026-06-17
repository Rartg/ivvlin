/**
 * Smoke tests for admin platform cost helpers.
 * Run: npx tsx scripts/test-admin-platform.ts
 */
import assert from "node:assert/strict";
import {
  CLAUDE_COST_PER_TOKEN_INR,
  estimateClaudeCostInr,
  formatInr,
  planPriceINR,
  WA_COST_PER_MESSAGE_INR,
} from "../src/lib/admin/platform-overview";

assert.equal(planPriceINR("starter"), 19999);
assert.equal(planPriceINR("growth"), 39999);
assert.equal(planPriceINR("enterprise"), 79999);
assert.equal(planPriceINR(null), 29999);

assert.equal(estimateClaudeCostInr(1000), 1000 * CLAUDE_COST_PER_TOKEN_INR);
assert.ok(formatInr(1234.5).includes("₹"));

const sampleLeadCost = estimateClaudeCostInr(5000) + 10 * WA_COST_PER_MESSAGE_INR;
assert.ok(sampleLeadCost > 0);

console.log("admin platform helpers: ok");
