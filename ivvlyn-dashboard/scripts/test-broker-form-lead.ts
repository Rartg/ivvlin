/**
 * Brokers Form lead classification tests.
 * Run: npx tsx scripts/test-broker-form-lead.ts
 */
import assert from "node:assert/strict";
import {
  BROKER_FORM_PROJECT_NAME,
  filterBillableLeads,
  isBrokerFormLead,
  META_BROKER_FORM_ID,
} from "../src/lib/leads/broker-form-lead";

assert.equal(isBrokerFormLead({ primary_project_name: BROKER_FORM_PROJECT_NAME }), true);
assert.equal(isBrokerFormLead({ property_interest: "Brokers Form" }), true);
assert.equal(isBrokerFormLead({ sources: `meta_form:${META_BROKER_FORM_ID}` }), true);
assert.equal(isBrokerFormLead({ form_kind: "brokers" }), true);
assert.equal(isBrokerFormLead({ primary_project_name: "Singapore Miracle" }), false);
assert.equal(isBrokerFormLead({ primary_project_name: null, property_interest: null }), false);

const mixed = [
  { lead_id: "a", primary_project_name: BROKER_FORM_PROJECT_NAME },
  { lead_id: "b", primary_project_name: "Oracle City" },
];
assert.deepEqual(filterBillableLeads(mixed).map((r) => r.lead_id), ["b"]);

console.log("OK broker-form-lead tests");
