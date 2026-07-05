#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

const repoRoot = path.resolve(new URL("../..", import.meta.url).pathname);
const source = process.env.VAANI_WORKFLOW_JSON || "/tmp/wf-live-after-takeover-webhook-hardening.json";
const patched = path.join(os.tmpdir(), `vaani-human-timeout-hardened-${process.pid}.json`);

execFileSync(
  "python3",
  [path.join(repoRoot, "ivvlyn-dashboard", "scripts", "patch_human_timeout_hardening.py"), source, patched],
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

async function runCodeNode(name, inputItems, nowIso = "2026-07-03T12:00:00.000Z") {
  const code = node(name).parameters?.jsCode ?? "";
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args) {
      super(args.length ? args[0] : nowIso);
    }
    static now() {
      return new RealDate(nowIso).getTime();
    }
    static parse(v) {
      return RealDate.parse(v);
    }
    static UTC(...args) {
      return RealDate.UTC(...args);
    }
  }
  const items = inputItems.map((json) => ({ json }));
  const context = {
    $input: {
      first: () => items[0],
      all: () => items,
    },
    console,
    String,
    Number,
    Boolean,
    Array,
    Object,
    JSON,
    Date: FixedDate,
    RegExp,
  };
  return vm.runInNewContext(`(async () => { ${code} })()`, context, { timeout: 1000 });
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

assert.equal(workflow.nodes.length, original.nodes.length, "node count unchanged");
assert.deepEqual(workflow.connections, original.connections, "connections unchanged");

const reachable = reachableFrom("Human Mode Timeout Check");
assert.deepEqual([...reachable].sort(), [
  "Fetch Human Mode Leads",
  "Human Mode Timeout Check",
  "Human Timeout Calculator",
  "Notify Salesperson - Human Timeout",
]);

for (const name of reachable) {
  const n = node(name);
  if (n.type === "n8n-nodes-base.code") {
    assert.doesNotMatch(n.parameters?.jsCode ?? "", /\$\$[12]/, `${name} must not contain escaped backrefs`);
  }
}

const fetchParams = node("Fetch Human Mode Leads").parameters ?? {};
assert.match(fetchParams.url, /takeover_at=not\.is\.null/);
assert.match(fetchParams.url, /NEXT_PUBLIC_SUPABASE_URL/);
assert.match(fetchParams.url, /limit=50/);
assert.doesNotMatch(JSON.stringify(fetchParams), /select=\*/);

const notifyParams = node("Notify Salesperson - Human Timeout").parameters ?? {};
assert.equal(notifyParams.url, "={{ (function(){ const key = String($env.INTERAKT_API_KEY || '').trim(); if (!key) throw new Error('human_timeout_missing_interakt_key'); return 'https://api.interakt.ai/v1/public/message/'; })() }}");
assert.doesNotMatch(JSON.stringify(notifyParams), /Clean Client Config|Fetch Client Config 1|916265447844|messaging_product/);
assert.match(notifyParams.jsonBody, /human timeout hardening v1/);
assert.equal(node("Notify Salesperson - Human Timeout").onError, "continueRegularOutput");

const baseLead = {
  id: "uuid-1",
  lead_id: "L-406199",
  name: "Harshit Test Lead",
  phone: "916265447844",
  score: 25,
  status: "warm",
  mode: "human",
  follow_up_paused: false,
  dnd: false,
  cold_locked: false,
  assigned_to: "919876543210",
  takeover_at: "2026-07-01T11:00:00.000Z",
};

const calcOut = await runCodeNode("Human Timeout Calculator", [
  [baseLead],
  { ...baseLead, id: "uuid-2", lead_id: "L-too-old", takeover_at: "2026-06-30T00:00:00.000Z" },
  { ...baseLead, id: "uuid-3", lead_id: "L-too-new", takeover_at: "2026-07-02T12:00:00.000Z" },
  { ...baseLead, id: "uuid-4", lead_id: "L-paused", follow_up_paused: true },
  { ...baseLead, id: "uuid-5", lead_id: "L-dnd", dnd: true },
  { ...baseLead, id: "uuid-6", lead_id: "L-closed", status: "closed" },
  { ...baseLead, id: "uuid-7", lead_id: "L-bad-phone", assigned_to: "12345" },
]);
assert.equal(calcOut.length, 1);
assert.equal(calcOut[0].json.lead_id, "L-406199");
assert.equal(calcOut[0].json.salesperson_phone, "919876543210");
assert.equal(calcOut[0].json.hours_in_human_mode, 49);
assert.equal(calcOut[0].json.needs_timeout_alert, true);

const messageBody = plain(evalExpression(notifyParams.jsonBody, calcOut[0].json));
assert.equal(messageBody.countryCode, "+91");
assert.equal(messageBody.phoneNumber, "9876543210");
assert.equal(messageBody.type, "Text");
assert.match(messageBody.data.message, /Human Mode Alert/);
assert.match(messageBody.data.message, /L-406199/);
assert.match(messageBody.data.message, /49h/);
assert.doesNotMatch(messageBody.data.message, /916265447844.*916265447844.*916265447844/);

assert.throws(
  () => evalExpression(notifyParams.jsonBody, { ...calcOut[0].json, salesperson_phone: "12345" }),
  /human_timeout_missing_sales_phone/,
);
assert.throws(
  () => evalExpression(notifyParams.jsonBody, { ...calcOut[0].json, needs_timeout_alert: false }),
  /human_timeout_not_eligible/,
);
assert.throws(
  () => evalExpression(notifyParams.url, {}, { INTERAKT_API_KEY: "" }),
  /human_timeout_missing_interakt_key/,
);

console.log("OK human-timeout-hardening");
console.log("  Timeout alerts use takeover_at age window and skip paused/DND/closed/invalid-phone leads");
console.log("  Notify node uses Interakt-shaped body with no hardcoded fallback phone");
console.log("  Connections and node count are unchanged");
