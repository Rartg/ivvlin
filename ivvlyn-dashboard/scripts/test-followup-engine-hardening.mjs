#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const repoRoot = path.resolve(new URL("../..", import.meta.url).pathname);
const source =
  process.env.VAANI_WORKFLOW_JSON ||
  (fs.existsSync("/tmp/vaani-after-lead-capture-hardening.json")
    ? "/tmp/vaani-after-lead-capture-hardening.json"
    : path.join(repoRoot, "assets", "Vaani.json"));
const patched = path.join(os.tmpdir(), `vaani-followup-hardened-${process.pid}.json`);

execFileSync(
  "python3",
  [path.join(repoRoot, "ivvlyn-dashboard", "scripts", "patch_followup_engine_hardening.py"), source, patched],
  { stdio: "pipe" },
);

const workflow = JSON.parse(fs.readFileSync(patched, "utf8"));
const byName = new Map(workflow.nodes.map((node) => [node.name, node]));

const sendNodes = [
  "Send WhatsApp - Properties",
  "Send WhatsApp - Urgent",
  "Send WhatsApp - Social Proof",
  "Send WhatsApp - Breakup",
  "Send WhatsApp - Email Nudge",
];

const notifyNodes = [
  "Notify Salesperson - Cold Lead",
  "Notify Salesperson - Email",
];

function node(name) {
  const found = byName.get(name);
  assert.ok(found, `${name} missing`);
  return found;
}

function headersOf(name) {
  return node(name).parameters?.headerParameters?.parameters ?? [];
}

function authorizationOf(name) {
  const header = headersOf(name).find((item) => item.name === "Authorization");
  assert.ok(header, `${name} missing Authorization header`);
  return String(header.value ?? "");
}

function reachableFrom(start) {
  const connections = workflow.connections ?? {};
  const seen = [];
  const queue = [start];
  while (queue.length) {
    const current = queue.shift();
    if (seen.includes(current)) continue;
    seen.push(current);
    for (const branch of connections[current]?.main ?? []) {
      for (const edge of branch ?? []) {
        if (edge?.node && !seen.includes(edge.node) && !queue.includes(edge.node)) queue.push(edge.node);
      }
    }
  }
  return seen;
}

for (const name of [...sendNodes, ...notifyNodes]) {
  const params = node(name).parameters ?? {};
  const url = String(params.url ?? "");
  const auth = authorizationOf(name);
  const allParams = JSON.stringify(params);

  assert.match(url, /followup engine hardening v1/, `${name} URL marker missing`);
  assert.match(url, /Merge Client Into Lead/, `${name} URL must use follow-up client merge`);
  assert.match(auth, /Merge Client Into Lead/, `${name} auth must use follow-up client merge`);
  assert.doesNotMatch(url, /Clean Client Config|Fetch Client Config 1/, `${name} URL has cross-flow config ref`);
  assert.doesNotMatch(auth, /Clean Client Config|Fetch Client Config 1/, `${name} auth has cross-flow config ref`);
  assert.match(allParams, /followup_missing_wa_phone_id/, `${name} must fail before building an empty Meta URL`);
  assert.match(allParams, /followup_missing_wa_token/, `${name} must fail before sending empty Bearer auth`);
}

for (const name of sendNodes) {
  const body = String(node(name).parameters?.jsonBody ?? "");
  assert.match(
    body,
    /d\.startsWith\('9191'\)&&d\.length===14|digits\.startsWith\('9191'\) && digits\.length === 14/,
    `${name} missing duplicate +91 normalizer`,
  );
  assert.doesNotMatch(body, /Fetch Client Config 1|Clean Client Config/, `${name} body has cross-flow config ref`);
}

for (const name of notifyNodes) {
  const body = String(node(name).parameters?.jsonBody ?? "");
  assert.match(body, /primary_salesperson_phone/, `${name} must use merged salesperson phone`);
  assert.match(body, /useInterakt/, `${name} must match selected provider body format`);
  assert.doesNotMatch(body, /Fetch Client Config 1|Clean Client Config/, `${name} body has cross-flow config ref`);
}

const reachable = reachableFrom("Schedule Trigger - Every Hour");
const reachableSet = new Set(reachable);
const refPattern = /\$\(['"]([^'"]+)['"]\)/g;
for (const name of reachable) {
  const refs = [...JSON.stringify(node(name).parameters ?? {}).matchAll(refPattern)].map((match) => match[1]);
  const outside = [...new Set(refs)].filter((ref) => !reachableSet.has(ref));
  assert.deepEqual(outside, [], `${name} references nodes outside Follow-Up Engine: ${outside.join(", ")}`);
}

console.log("OK followup-engine-hardening");
console.log(`  Patched and scanned ${reachable.length} reachable Follow-Up nodes`);
console.log("  Send nodes use Merge Client Into Lead for WA URL/auth");
console.log("  Notify nodes use merged salesperson phone and provider-matched body");
console.log("  Duplicate +91 phone normalizer is present in follow-up sends");
