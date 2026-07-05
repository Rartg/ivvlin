#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

const repoRoot = path.resolve(new URL("../..", import.meta.url).pathname);
const source = process.env.VAANI_WORKFLOW_JSON || "/tmp/wf-live-after-human-timeout-hardening.json";
const patched = path.join(os.tmpdir(), `vaani-zoho-poll-hardened-${process.pid}.json`);

execFileSync(
  "python3",
  [path.join(repoRoot, "ivvlyn-dashboard", "scripts", "patch_zoho_poll_hardening.py"), source, patched],
  { stdio: "pipe" },
);

const workflow = JSON.parse(fs.readFileSync(patched, "utf8"));
const original = JSON.parse(fs.readFileSync(source, "utf8"));
const byName = new Map(workflow.nodes.map((node) => [node.name, node]));
const con = workflow.connections ?? {};

function node(name) {
  const found = byName.get(name);
  assert.ok(found, `${name} missing`);
  return found;
}

function reachableFrom(start) {
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    const cur = stack.pop();
    for (const row of con[cur]?.main ?? []) {
      for (const edge of row) {
        const next = edge.node;
        if (next && !seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
  }
  return seen;
}

function expressionSource(value) {
  const expr = String(value ?? "");
  assert.ok(expr.startsWith("={{"), `not an n8n expression: ${expr.slice(0, 80)}`);
  let inner = expr.slice(3).trim();
  if (inner.endsWith("}}")) inner = inner.slice(0, -2).trim();
  return inner;
}

function n8nLookup(lookup = {}) {
  return (name) => ({
    item: { json: lookup[name] ?? {} },
    first: () => ({ json: lookup[name] ?? {} }),
  });
}

function evalExpression(expr, json, env = {}, lookup = {}) {
  return vm.runInNewContext(expressionSource(expr), {
    $json: json,
    $env: {
      SUPABASE_URL: "https://db.supabase.co",
      NEXT_PUBLIC_SUPABASE_URL: "https://db.supabase.co",
      SSP_CLIENT_ID: "370d4053-be24-4368-8f8b-68d8d9da4b03",
      DEFAULT_CLIENT_ID: "370d4053-be24-4368-8f8b-68d8d9da4b03",
      N8N_BASE_URL: "https://n8n.ivvlin.com",
      ...env,
    },
    $now: { toISO: () => "2026-07-03T12:00:00.000Z" },
    $: n8nLookup(lookup),
    encodeURIComponent,
    Math,
    String,
    Number,
    Boolean,
    Array,
    Object,
    JSON,
    Date,
    RegExp,
    Error,
  }, { timeout: 1000 });
}

async function runCodeNode(name, inputJsons, env = {}, lookup = {}) {
  const code = node(name).parameters?.jsCode ?? "";
  const items = inputJsons.map((json) => ({ json }));
  const context = {
    $input: {
      first: () => items[0],
      all: () => items,
    },
    $env: {
      ZOHO_REFRESH_TOKEN: "refresh",
      ZOHO_CLIENT_ID: "client",
      ZOHO_CLIENT_SECRET: "secret",
      ZOHO_ACCOUNTS_DOMAIN: "https://accounts.zoho.in",
      ZOHO_CRM_API_DOMAIN: "https://www.zohoapis.in",
      SSP_CLIENT_ID: "370d4053-be24-4368-8f8b-68d8d9da4b03",
      DEFAULT_CLIENT_ID: "370d4053-be24-4368-8f8b-68d8d9da4b03",
      ...env,
    },
    $: n8nLookup(lookup),
    console,
    String,
    Number,
    Boolean,
    Array,
    Object,
    JSON,
    Date,
    RegExp,
    Math,
  };
  return vm.runInNewContext(`(async () => { ${code} })()`, context, { timeout: 1000 });
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

assert.equal(workflow.nodes.length, original.nodes.length, "node count unchanged");
assert.deepEqual(workflow.connections, original.connections, "connections unchanged");

const reachable = reachableFrom("Zoho Lead Poll Trigger");
assert.ok(reachable.has("Prep Zoho Token Refresh"));
assert.ok(reachable.has("Zoho - Fetch New Leads"));
assert.ok(reachable.has("Process Zoho Leads"));
assert.ok(reachable.has("Create Lead from Zoho"));
assert.ok(reachable.has("Trigger Vaani First Message"));

for (const name of reachable) {
  const n = node(name);
  if (n.type === "n8n-nodes-base.code") {
    assert.doesNotMatch(n.parameters?.jsCode ?? "", /\$\$[12]/, `${name} must not contain escaped backrefs`);
  }
}

for (const name of [
  "Prep Zoho Token Refresh",
  "Prep Zoho Read",
  "Process Zoho Leads",
  "Zoho Dedup Logic",
  "Create Lead from Zoho",
  "Prep Vaani Trigger",
  "Trigger Vaani First Message",
  "Prep Lead Counter Increment",
]) {
  assert.match(JSON.stringify(node(name)), /zoho poll hardening v1/, `${name} marker missing`);
}

const missingCreds = await runCodeNode("Prep Zoho Token Refresh", [{}], {
  ZOHO_REFRESH_TOKEN: "",
  ZOHO_CLIENT_ID: "",
  ZOHO_CLIENT_SECRET: "",
});
assert.equal(missingCreds[0].json.skip_zoho_poll, true);

const readSkip = await runCodeNode("Prep Zoho Read", [{ skip_zoho_poll: true }]);
assert.equal(readSkip.length, 0);
const readError = await runCodeNode("Prep Zoho Read", [{ error: "bad token" }]);
assert.equal(readError.length, 0);
const readOk = await runCodeNode("Prep Zoho Read", [{ access_token: "tok" }], {
  ZOHO_CRM_API_DOMAIN: "https://www.zohoapis.in",
});
assert.equal(readOk[0].json.api_domain, "https://www.zohoapis.in/crm/v2");
assert.equal(readOk[0].json.access_token, "tok");

const processed = await runCodeNode("Process Zoho Leads", [{
  data: [
    {
      id: "584900000001",
      First_Name: "Harshit",
      Last_Name: "Zoho",
      Phone: "+91 62654 47844",
      Email: "h@example.com",
      Lead_Source: "Website Form",
      Campaign_Name: "July Campaign",
      Description: "Project: Singapore Miracle\nInterested",
      Owner: { name: "Nayan" },
      Modified_Time: "2026-07-03T10:00:00+05:30",
    },
    { id: "no-phone", First_Name: "No", Last_Name: "Phone" },
    { id: "584900000001", First_Name: "Duplicate", Phone: "6265447844" },
  ],
}]);
assert.equal(processed.length, 1);
assert.equal(processed[0].json.phone, "916265447844");
assert.equal(processed[0].json.source, "website");
assert.equal(processed[0].json.project, "Singapore Miracle");
assert.equal(processed[0].json.client_id, "370d4053-be24-4368-8f8b-68d8d9da4b03");

const processedErr = await runCodeNode("Process Zoho Leads", [{ error: "zoho failed" }]);
assert.equal(processedErr.length, 0);

const dedupExisting = await runCodeNode(
  "Zoho Dedup Logic",
  [[{ id: "lead-uuid", lead_id: "L-1", phone: "916265447844", stage: "new", status: "new" }]],
  {},
  { "Process Zoho Leads": processed[0].json },
);
assert.equal(dedupExisting[0].json.already_in_supabase, true);
assert.equal(dedupExisting[0].json.existing_id, "lead-uuid");

const dedupNew = await runCodeNode("Zoho Dedup Logic", [[]], {}, { "Process Zoho Leads": processed[0].json });
assert.equal(dedupNew[0].json.already_in_supabase, false);

const createBody = plain(evalExpression(node("Create Lead from Zoho").parameters.jsonBody, processed[0].json));
assert.equal(createBody.lead_id, "ZL-584900000001");
assert.equal(createBody.phone, "916265447844");
assert.equal(createBody.client_id, "370d4053-be24-4368-8f8b-68d8d9da4b03");
assert.equal(createBody.vaani_managed, true);
assert.equal(createBody.follow_up_step, 1);
assert.throws(
  () => evalExpression(node("Create Lead from Zoho").parameters.jsonBody, { ...processed[0].json, phone: "" }),
  /zoho_poll_missing_phone/,
);
assert.throws(
  () => evalExpression(
    node("Create Lead from Zoho").parameters.jsonBody,
    { ...processed[0].json, client_id: "" },
    { SSP_CLIENT_ID: "", DEFAULT_CLIENT_ID: "" },
  ),
  /zoho_poll_missing_client_id/,
);

const prepTrigger = await runCodeNode(
  "Prep Vaani Trigger",
  [[createBody]],
  {},
  { "Zoho Dedup Logic": processed[0].json },
);
assert.equal(prepTrigger[0].json.trigger_vaani, true);
assert.equal(prepTrigger[0].json.lead_id, "ZL-584900000001");
const prepTriggerErr = await runCodeNode("Prep Vaani Trigger", [{ error: "insert failed" }], {}, {
  "Zoho Dedup Logic": processed[0].json,
});
assert.equal(prepTriggerErr.length, 0);

const triggerUrl = evalExpression(node("Trigger Vaani First Message").parameters.url, {}, {
  N8N_WEBHOOK_BASE: "https://example.test/",
});
assert.equal(triggerUrl, "https://example.test/webhook/lead-capture");
const triggerBody = plain(evalExpression(
  node("Trigger Vaani First Message").parameters.jsonBody,
  prepTrigger[0].json,
  {},
  { "Zoho Dedup Logic": processed[0].json },
));
assert.equal(triggerBody.phone, "916265447844");
assert.equal(triggerBody.client_id, "370d4053-be24-4368-8f8b-68d8d9da4b03");
assert.equal(triggerBody.zoho_lead_id, "584900000001");

const counter = await runCodeNode("Prep Lead Counter Increment", [createBody]);
assert.equal(counter[0].json.client_id, "370d4053-be24-4368-8f8b-68d8d9da4b03");
const counterErr = await runCodeNode("Prep Lead Counter Increment", [{ error: "insert failed" }]);
assert.equal(counterErr.length, 0);

assert.match(node("Increment Lead Credits Used").parameters.url, /NEXT_PUBLIC_SUPABASE_URL/);
assert.equal(node("Create Lead from Zoho").onError, "continueRegularOutput");
assert.equal(node("Trigger Vaani First Message").onError, "continueRegularOutput");

console.log("OK zoho-poll-hardening");
console.log("  Missing Zoho creds and Zoho error outputs stop before fetch/process");
console.log("  Zoho leads normalize phone/client_id and skip no-phone/duplicate items");
console.log("  Create/trigger/counter prep nodes block error-shaped upstream outputs");
