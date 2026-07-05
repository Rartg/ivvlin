#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

const repoRoot = path.resolve(new URL("../..", import.meta.url).pathname);
const source = process.env.VAANI_WORKFLOW_JSON || "/tmp/wf-live-before-meta-webhook-audit.json";
const patched = path.join(os.tmpdir(), `vaani-meta-webhook-hardened-${process.pid}.json`);

execFileSync(
  "python3",
  [path.join(repoRoot, "ivvlyn-dashboard", "scripts", "patch_meta_webhook_hardening.py"), source, patched],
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

function runCodeNode(name, inputJson, env = {}) {
  const code = node(name).parameters?.jsCode ?? "";
  const context = {
    $input: {
      first: () => ({ json: inputJson }),
      all: () => [{ json: inputJson }],
    },
    $env: env,
    console,
    String,
    Number,
    Boolean,
    Array,
    Object,
    JSON,
    Date,
    RegExp,
    encodeURIComponent,
  };
  return vm.runInNewContext(`(async () => { ${code} })()`, context, { timeout: 2000 });
}

function expressionSource(value) {
  const expr = String(value ?? "");
  assert.ok(expr.startsWith("={{"), `not an n8n expression: ${expr.slice(0, 80)}`);
  let inner = expr.slice(3).trim();
  if (inner.endsWith("}}")) inner = inner.slice(0, -2).trim();
  return inner;
}

function evalJsonBody(json, env = {}) {
  const context = {
    $json: json,
    $env: {
      N8N_BASE_URL: "https://n8n.ivvlin.com",
      ...env,
    },
    String,
    Number,
    Boolean,
    Array,
    Object,
    JSON,
    Date,
    RegExp,
    Error,
  };
  return vm.runInNewContext(expressionSource(node("Forward Meta Lead Capture").parameters.jsonBody), context, {
    timeout: 1000,
  });
}

const reachable = reachableFrom("Meta Webhook");
assert.ok(reachable.has("Process Meta Leadgen"));
assert.ok(reachable.has("Forward Meta Lead Capture"));
assert.ok(reachable.has("Identify Event"));
assert.ok(reachable.has("Forward to Workflow 1"));

for (const name of reachable) {
  const n = byName.get(name);
  if (!n || n.type !== "n8n-nodes-base.code") continue;
  const code = n.parameters?.jsCode ?? "";
  assert.doesNotMatch(code, /\$\$[12]/, `${name} must not contain escaped replacement backrefs in Code node`);
}

assert.equal(workflow.nodes.length, original.nodes.length, "node count unchanged");
assert.equal(con["Meta Webhook"]?.main?.[0]?.[0]?.node, "Handle Verification");
assert.equal(con["Process Meta Leadgen"]?.main?.[0]?.[0]?.node, "Forward Meta Lead Capture");

const forward = node("Forward Meta Lead Capture");
assert.equal(forward.type, "n8n-nodes-base.httpRequest");
assert.equal(forward.onError, "continueRegularOutput");
assert.match(forward.parameters?.jsonBody ?? "", /meta webhook hardening v1/);
assert.match(forward.notes ?? "", /meta webhook hardening v1/);

const validLead = {
  event: "lead_capture",
  client_id: "370d4053-be24-4368-8f8b-68d8d9da4b03",
  name: "Harshit Meta Test",
  phone: "+91 62654 47844",
  source: "meta_lead_form",
  channel: "facebook",
  preferred_channel: "whatsapp",
  form_id: "26991139973912878",
  primary_project_name: "Riyasat Mahal",
};
const forwarded = evalJsonBody(validLead);
assert.equal(forwarded.phone, "916265447844");
assert.equal(forwarded.phone_number, "916265447844");
assert.equal(forwarded.source, "meta_lead_form");
assert.equal(forwarded.event, "lead_capture");

for (const bad of [
  { ...validLead, event: "error" },
  { ...validLead, client_id: "" },
  { ...validLead, phone: "" },
  { ...validLead, source: "facebook_dm" },
]) {
  assert.throws(() => evalJsonBody(bad), /meta_forward_/, `bad payload should not forward: ${JSON.stringify(bad)}`);
}

const verifyOut = await runCodeNode(
  "Handle Verification",
  { query: { "hub.mode": "subscribe", "hub.verify_token": "ok-token", "hub.challenge": "CHALLENGE" } },
  { META_VERIFY_TOKEN: "ok-token" },
);
assert.equal(verifyOut[0].json.isVerification, true);
assert.equal(verifyOut[0].json.challenge, "CHALLENGE");

const leadgenPost = await runCodeNode("Parse Meta POST", {
  body: {
    object: "page",
    entry: [
      {
        id: "PAGE-1",
        changes: [
          {
            field: "leadgen",
            value: {
              leadgen_id: "LEADGEN-1",
              page_id: "PAGE-1",
              form_id: "26991139973912878",
              ad_id: "AD-1",
            },
          },
        ],
      },
    ],
  },
});
assert.equal(leadgenPost[0].json.isLeadgen, true);
assert.equal(leadgenPost[0].json.leadgen_id, "LEADGEN-1");
assert.equal(leadgenPost[0].json.form_id, "26991139973912878");

const nonLeadgenPost = await runCodeNode("Parse Meta POST", {
  body: {
    object: "page",
    entry: [
      {
        id: "PAGE-1",
        messaging: [{ sender: { id: "PSID-1" }, message: { mid: "m_1", text: "details" } }],
      },
    ],
  },
});
assert.equal(nonLeadgenPost[0].json.isLeadgen, false);

const identifyDm = await runCodeNode("Identify Event", {
  body: {
    object: "page",
    entry: [
      {
        id: "PAGE-1",
        messaging: [{ sender: { id: "PSID-1" }, message: { mid: "m_1", text: "details" } }],
      },
    ],
  },
});
assert.equal(identifyDm[0].json.channel, "facebook_dm");
assert.equal(identifyDm[0].json.sid, "PSID-1");
assert.equal(identifyDm[0].json.text, "details");

console.log("OK meta-webhook-hardening");
console.log("  Meta verification, leadgen parse, and DM identify cases execute locally");
console.log("  Forward Meta Lead Capture only accepts valid lead_capture payloads");
console.log("  Reachable Code nodes are scanned for escaped $1/$2 backref leakage");
