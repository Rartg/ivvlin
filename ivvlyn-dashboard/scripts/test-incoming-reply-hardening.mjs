#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

const repoRoot = path.resolve(new URL("../..", import.meta.url).pathname);
const source = process.env.VAANI_WORKFLOW_JSON || "/tmp/wf-live-20260703.json";
const patched = path.join(os.tmpdir(), `vaani-incoming-reply-hardened-${process.pid}.json`);

execFileSync(
  "python3",
  [path.join(repoRoot, "ivvlyn-dashboard", "scripts", "patch_incoming_reply_hardening.py"), source, patched],
  { stdio: "pipe" },
);

const workflow = JSON.parse(fs.readFileSync(patched, "utf8"));
const byName = new Map(workflow.nodes.map((node) => [node.name, node]));

function node(name) {
  const found = byName.get(name);
  assert.ok(found, `${name} missing`);
  return found;
}

function expressionSource(value) {
  const expr = String(value ?? "");
  assert.ok(expr.startsWith("={{"), `not an n8n expression: ${expr.slice(0, 80)}`);
  let inner = expr.slice(3).trim();
  if (inner.endsWith("}}")) inner = inner.slice(0, -2).trim();
  return inner;
}

function evalExpression(expr, refs, currentJson = {}) {
  const context = {
    $json: currentJson,
    $now: { toISO: () => "2026-07-03T08:00:00.000Z" },
    $: (name) => ({
      first: () => ({ json: refs[name] ?? {} }),
      item: { json: refs[name] ?? {} },
    }),
    Array,
    String,
    RegExp,
  };
  return vm.runInNewContext(expressionSource(expr), context, { timeout: 1000 });
}

function aiModeValue(currentJson, refs = {}) {
  const conditions = node("Check AI Mode").parameters.conditions.conditions;
  return evalExpression(conditions[0].leftValue, refs, currentJson);
}

assert.equal(aiModeValue({ mode: "ai" }), "ai", "plain object AI lead must route to Vaani");
assert.equal(aiModeValue({ mode: "" }), "ai", "blank mode should default to AI");
assert.equal(aiModeValue([{ mode: "ai" }]), "ai", "array-shaped lead remains supported");
assert.equal(aiModeValue({ mode: "human" }), "human", "human mode must not auto-reply");
assert.equal(
  aiModeValue({ mode: "ai" }, { "Extract Phone Number": { skip_ai_reply: true } }),
  "human",
  "empty/non-text inbound events must not auto-reply",
);

const extractCode = String(node("Extract Phone Number").parameters.jsCode || "");
assert.match(extractCode, /skip_ai_reply/);
assert.match(extractCode, /empty_or_non_text_inbound/);

const uuid = "11111111-2222-4333-8444-555555555555";
const inboundBody = evalExpression(node("Log Inbound Message").parameters.jsonBody, {
  "Read Leads - Reply Detection": [{ id: uuid, lead_id: "L-123" }],
  "Extract Phone Number": {
    channel: "whatsapp",
    message_body: "Brochure bhejo",
    message_id: "wamid.test",
  },
});
assert.equal(inboundBody.lead_id, uuid, "inbound log must pick UUID from array Supabase response");
assert.equal(inboundBody.message_body, "Brochure bhejo");
assert.equal(inboundBody.provider_message_id, "wamid.test");

const outboundBody = evalExpression(node("Log Outbound Message").parameters.jsonBody, {
  "Read Leads - Reply Detection": [{ id: uuid, lead_id: "L-123" }],
  "Parse Enhanced Reply": { reply_text: "Yeh lo brochure: https://example.com/brochure.pdf" },
});
assert.equal(outboundBody.lead_id, uuid, "outbound log must pick UUID from array Supabase response");
assert.match(outboundBody.message_body, /brochure/);

const con = workflow.connections ?? {};
assert.equal(
  con["Check AI Mode"]?.main?.[0]?.[0]?.node,
  "Log Inbound Message",
  "AI branch should enter reply pipeline",
);
assert.equal(
  con["Check AI Mode"]?.main?.[1]?.[0]?.node,
  "Fetch Client For Forward",
  "non-AI branch should forward to salesperson",
);
assert.equal(node("Log Inbound Message").onError, "continueRegularOutput");
assert.equal(node("Log Outbound Message").onError, "continueRegularOutput");

console.log("OK incoming-reply-hardening");
console.log("  Check AI Mode supports object and array lead shapes");
console.log("  Human mode still bypasses Vaani auto-reply");
console.log("  Empty/non-text inbound payloads bypass Vaani auto-reply");
console.log("  Inbound/outbound message logs pick UUID from array Supabase responses");
