#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = dirname(fileURLToPath(import.meta.url));
const resolveSrc = readFileSync(join(root, "ctwa_project_resolve.js"), "utf8");
const zohoSrc = readFileSync(join(root, "zoho_crm_direct.js"), "utf8");

const sandbox = {
  console,
  Intl,
  Date,
  Math,
  $env: {},
};
vm.runInNewContext(`${resolveSrc}\n${zohoSrc}`, sandbox);

const {
  buildZohoLeadRecord,
  buildZohoUpsertPayload,
  normalizeZohoProjectName,
  normalizeZohoPhone,
  formatZohoExpectedActionDate,
} = sandbox;

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

const projectCases = [
  ["Singapore Miracle", "Miracle"],
  ["Miracle", "Miracle"],
  ["Riyasat Mahal", "Riyasat Mahal"],
  ["The Grand Riyasat", "Riyasat Mahal"],
  ["Oracle City", "Oracle city"],
  ["Singapore Oracle City", "Oracle city"],
  ["The Grand Virasat", "Virasat A"],
  ["Virasat", "Virasat A"],
  ["Singapore One Street", "One Street"],
  ["One Street", "One Street"],
  ["Maharaja", "Maharaja"],
  ["King Estate Maharaja", "Maharaja"],
  ["Luxuria", "Luxuria B"],
  ["Luxuria B", "Luxuria B"],
];
for (const [input, expected] of projectCases) {
  assert.equal(normalizeZohoProjectName(input), expected, input);
}

assert.equal(normalizeZohoPhone("62654 47844"), "+916265447844");
assert.equal(normalizeZohoPhone("916265447844"), "+916265447844");
assert.equal(normalizeZohoPhone("+91 62654 47844"), "+916265447844");
assert.equal(normalizeZohoPhone("16265447844"), "+916265447844");
assert.equal(normalizeZohoPhone("+91 16265 447844"), "+916265447844");
assert.equal(formatZohoExpectedActionDate("2026-07-05T05:30:00.000Z"), "0705,2026 11:00AM");

const newLead = buildZohoLeadRecord({
  name: "Harshit Test",
  phone: "6265447844",
  source: "whatsapp",
  primary_project_name: "Singapore One Street",
  lead_id: "L-ONE",
  message: "Interested in One Street",
});
assert.equal(newLead.record.Phone, "+916265447844");
assert.deepEqual(plain(newLead.record.Project_Name), ["One Street"]);
assert.equal(newLead.record.Next_Course_of_Action, "Call Back");
assert.equal(newLead.record.Expected_Date_For_Next_Course_of_Action.length, "0705,2026 11:00AM".length);
assert.match(newLead.record.Next_Course_of_Action_Remarks, /Call back Harshit Test for One Street/);
assert.match(newLead.record.Description, /Project: One Street/);
assert.match(newLead.record.Description, /Next Course of Action: Call Back/);

const miracleLead = buildZohoLeadRecord({
  name: "Miracle Buyer",
  phone: "6265447844",
  source: "ctwa_whatsapp",
  primary_project_name: "Singapore Miracle",
  lead_id: "L-MIR",
  message: "Interested in Miracle, send me details #miracle",
});
assert.deepEqual(plain(miracleLead.record.Project_Name), ["Miracle"]);
assert.match(miracleLead.record.Description, /Project: Miracle/);
assert.doesNotMatch(miracleLead.record.Description, /Project: Singapore Miracle/);

const visitLead = buildZohoLeadRecord(
  {
    name: "Riya Client",
    phone: "+91 98765 43210",
    primary_project_name: "The Grand Virasat",
    lead_id: "L-VIR",
    stage: "site_visit_booked",
  },
  {
    stage: "site_visit_booked",
    status: "warm",
    site_visit_at: "2026-07-05T05:30:00.000Z",
    site_visit_note: "Site visit booked",
  },
);
assert.equal(visitLead.record.Phone, "+919876543210");
assert.deepEqual(plain(visitLead.record.Project_Name), ["Virasat A"]);
assert.equal(visitLead.record.Next_Course_of_Action, "Planning Site Visit");
assert.equal(visitLead.record.Expected_Date_For_Next_Course_of_Action, "0705,2026 11:00AM");
assert.match(visitLead.record.Next_Course_of_Action_Remarks, /Planning site visit/);

const bookingPayload = buildZohoUpsertPayload({
  name: "Maharaja Buyer",
  phone: "9876543210",
  primary_project_name: "Maharaja",
  lead_id: "L-MAH",
  message: "I am planning to book plot",
});
assert.deepEqual(plain(bookingPayload.data[0].Project_Name), ["Maharaja"]);
assert.equal(bookingPayload.data[0].Phone, "+919876543210");
assert.equal(bookingPayload.data[0].Next_Course_of_Action, "Pllaning to Book Plot");
assert.match(bookingPayload.data[0].Next_Course_of_Action_Remarks, /planning to book plot/i);

const brokerPayload = buildZohoUpsertPayload({
  name: "Broker Partner",
  phone: "9691523828",
  primary_project_name: "Brokers Form",
  source: "meta_lead_form",
  form_kind: "brokers",
  form_id: "1545979390490154",
  project_slug: "brokers-form",
  lead_id: "L-BROKER",
});
assert.deepEqual(plain(brokerPayload.data[0].Project_Name), ["Brokers Form"]);
assert.equal(brokerPayload.data[0].Phone, "+919691523828");
assert.match(brokerPayload.data[0].Description, /Project: Brokers Form/);

console.log("OK zoho-crm-field-mapping");
console.log("  Zoho project names match client labels");
console.log("  Zoho Phone uses +91 format");
console.log("  Next Course of Action and Expected Date fields are populated");
