#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

const repoRoot = path.resolve(new URL("../..", import.meta.url).pathname);
const source = process.env.VAANI_WORKFLOW_JSON || "/tmp/wf-live-after-meta-webhook-hardening.json";
const patched = path.join(os.tmpdir(), `vaani-takeover-webhook-hardened-${process.pid}.json`);

execFileSync(
  "python3",
  [path.join(repoRoot, "ivvlyn-dashboard", "scripts", "patch_takeover_webhook_hardening.py"), source, patched],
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

function evalExpression(expr, json, env = {}) {
  return vm.runInNewContext(expressionSource(expr), {
    $json: json,
    $env: {
      SUPABASE_URL: "https://db.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-role",
      INTERAKT_API_KEY: "interakt-key",
      ...env,
    },
    $now: { toISO: () => "2026-07-03T12:00:00.000Z" },
    encodeURIComponent,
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

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

async function runCodeNode(name, inputJson) {
  const code = node(name).parameters?.jsCode ?? "";
  const context = {
    $input: {
      first: () => ({ json: inputJson }),
      all: () => [{ json: inputJson }],
    },
    console,
    String,
    Number,
    Boolean,
    Array,
    Object,
    JSON,
    Date,
    RegExp,
  };
  return vm.runInNewContext(`(async () => { ${code} })()`, context, { timeout: 1000 });
}

assert.equal(workflow.nodes.length, original.nodes.length, "node count unchanged");
assert.deepEqual(workflow.connections, original.connections, "connections unchanged");

const reachable = reachableFrom("Takeover Webhook");
assert.deepEqual(
  [...reachable].sort(),
  [
    "Confirm Handback",
    "Confirm Takeover",
    "NoOp - Invalid",
    "Parse Command",
    "Route Command",
    "Set AI Mode",
    "Set Human Mode",
    "Takeover Webhook",
    "Valid Command?",
  ],
);

for (const name of reachable) {
  const n = node(name);
  if (n.type === "n8n-nodes-base.code") {
    assert.doesNotMatch(n.parameters?.jsCode ?? "", /\$\$[12]/, `${name} must not contain escaped backrefs`);
  }
}

for (const name of ["Confirm Takeover", "Confirm Handback"]) {
  const params = node(name).parameters ?? {};
  assert.equal(params.url, "={{ (function(){ const key = String($env.INTERAKT_API_KEY || '').trim(); if (!key) throw new Error('takeover_notify_missing_interakt_key'); return 'https://api.interakt.ai/v1/public/message/'; })() }}");
  assert.doesNotMatch(JSON.stringify(params), /Clean Client Config|Fetch Client Config 1/);
  assert.match(params.jsonBody, /takeover webhook hardening v1/);
  assert.equal(node(name).onError, "continueRegularOutput");
}

for (const name of ["Set Human Mode", "Set AI Mode"]) {
  const params = node(name).parameters ?? {};
  assert.match(params.url, /encodeURIComponent/);
  assert.match(params.url, /NEXT_PUBLIC_SUPABASE_URL/);
  assert.equal(node(name).onError, "continueRegularOutput");
}

const parsedTake = await runCodeNode("Parse Command", {
  body: { message: "take L-406199", from: "+91 98765 43210" },
});
assert.equal(parsedTake[0].json.command, "takeover");
assert.equal(parsedTake[0].json.lead_id, "L-406199");
assert.equal(parsedTake[0].json.salesperson_phone, "919876543210");
assert.equal(parsedTake[0].json.raw_message, "take L-406199");

const parsedAi = await runCodeNode("Parse Command", {
  body: { text: "AI L-406199", mobile: "9876543210" },
});
assert.equal(parsedAi[0].json.command, "handback");
assert.equal(parsedAi[0].json.lead_id, "L-406199");
assert.equal(parsedAi[0].json.salesperson_phone, "919876543210");

const parsedBad = await runCodeNode("Parse Command", { body: { text: "hello" } });
assert.equal(parsedBad[0].json.command, "unknown");
assert.equal(parsedBad[0].json.lead_id, "");

assert.equal(
  evalExpression(node("Set Human Mode").parameters.url, { lead_id: "L-406199" }),
  "https://db.supabase.co/rest/v1/leads?lead_id=eq.L-406199",
);
assert.deepEqual(plain(evalExpression(node("Set Human Mode").parameters.jsonBody, {
  salesperson_phone: "919876543210",
})), {
  mode: "human",
  assigned_to: "919876543210",
  takeover_at: "2026-07-03T12:00:00.000Z",
});
assert.deepEqual(plain(evalExpression(node("Set AI Mode").parameters.jsonBody, {})), {
  mode: "ai",
  handback_at: "2026-07-03T12:00:00.000Z",
});

const takeoverMessage = plain(evalExpression(node("Confirm Takeover").parameters.jsonBody, {
  lead_id: "L-406199",
  name: "Harshit Test Lead",
  mode: "human",
  assigned_to: "919876543210",
}));
assert.equal(takeoverMessage.countryCode, "+91");
assert.equal(takeoverMessage.phoneNumber, "9876543210");
assert.equal(takeoverMessage.type, "Text");
assert.match(takeoverMessage.data.message, /TAKEOVER CONFIRMED/);
assert.match(takeoverMessage.data.message, /AI L-406199/);

const handbackMessage = plain(evalExpression(node("Confirm Handback").parameters.jsonBody, [{
  lead_id: "L-406199",
  name: "Harshit Test Lead",
  mode: "ai",
  assigned_to: "919876543210",
}]));
assert.equal(handbackMessage.phoneNumber, "9876543210");
assert.match(handbackMessage.data.message, /AI MODE RESTORED/);

assert.throws(
  () => evalExpression(node("Confirm Takeover").parameters.jsonBody, {
    error: "Supabase failed",
  }),
  /takeover_lead_not_found/,
);
assert.throws(
  () => evalExpression(node("Confirm Takeover").parameters.jsonBody, {
    lead_id: "L-406199",
    mode: "ai",
    assigned_to: "919876543210",
  }),
  /takeover_mode_update_not_confirmed/,
);
assert.throws(
  () => evalExpression(node("Confirm Takeover").parameters.url, {}, { INTERAKT_API_KEY: "" }),
  /takeover_notify_missing_interakt_key/,
);

console.log("OK takeover-webhook-hardening");
console.log("  Commands parse for TAKE/AI with normalized salesperson phone");
console.log("  Supabase updates are encoded and confirmation sends no longer reference unreachable config nodes");
console.log("  Confirmation sends are blocked when update output is missing or mode was not changed");
