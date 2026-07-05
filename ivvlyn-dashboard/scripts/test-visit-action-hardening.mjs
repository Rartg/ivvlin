#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const repoRoot = path.resolve(new URL("../..", import.meta.url).pathname);
const source = process.env.VAANI_WORKFLOW_JSON || "/tmp/wf-live-after-lead-capture-and-router-dup-guard.json";
const patched = path.join(os.tmpdir(), `vaani-visit-action-hardened-${process.pid}.json`);

execFileSync(
  "python3",
  [path.join(repoRoot, "ivvlyn-dashboard", "scripts", "patch_visit_action_hardening.py"), source, patched],
  { stdio: "pipe" },
);

const workflow = JSON.parse(fs.readFileSync(patched, "utf8"));
const byName = new Map(workflow.nodes.map((node) => [node.name, node]));
const con = workflow.connections ?? {};

function node(name) {
  const found = byName.get(name);
  assert.ok(found, `${name} missing`);
  return found;
}

const processVisit = node("Process Visit Action");
const processCode = processVisit.parameters?.jsCode ?? "";
assert.equal(processVisit.onError, "continueRegularOutput");
assert.match(processCode, /visit action hardening v1/);
assert.doesNotMatch(processCode, /\$\$1|\$\$2/, "Code node must not contain escaped replacement backrefs");
assert.match(processCode, /stripLeakedReplacementPlaceholders/);
assert.match(processCode, /no_show,reschedule_requested/);
assert.match(processCode, /status=in\.\(confirmed,scheduled,booked,no_show,reschedule_requested\)/);

for (const name of ["Mark Visit Complete", "Mark Visit No Show", "Mark Visit Rescheduled", "Trigger No Show Message"]) {
  const n = node(name);
  assert.equal(n.type, "n8n-nodes-base.code", `${name} should be a Code node`);
  assert.equal(n.typeVersion, 2, `${name} type version`);
  assert.equal(n.onError, "continueRegularOutput", `${name} should not block the reply flow`);
  assert.match(n.parameters?.jsCode ?? "", /visit action hardening v1/, `${name} marker`);
}

const completeCode = node("Mark Visit Complete").parameters.jsCode;
assert.match(completeCode, /stage: 'site_visit_completed'/);
assert.match(completeCode, /status: 'completed'/);
assert.match(completeCode, /lead_id=eq/);

const noShowCode = node("Mark Visit No Show").parameters.jsCode;
assert.match(noShowCode, /action: 'no_show'/);
assert.match(noShowCode, /send_message: true/);
assert.match(noShowCode, /status=in\.\('/);

const triggerCode = node("Trigger No Show Message").parameters.jsCode;
assert.match(triggerCode, /\/webhook\/visit-action/);
assert.match(triggerCode, /visit_id/);
assert.doesNotMatch(triggerCode, /status=eq\.confirmed/, "trigger must not search confirmed after no-show mutation");

const rescheduleCode = node("Mark Visit Rescheduled").parameters.jsCode;
assert.match(rescheduleCode, /reschedule_requested/);
assert.match(rescheduleCode, /stage: 'site_visit_booked'/);
assert.doesNotMatch(rescheduleCode, /status":"rescheduled/, "reschedule command must not corrupt schedule without a new time");

assert.equal(con["Webhook - Visit Action"]?.main?.[0]?.[0]?.node, "Process Visit Action");
assert.equal(con["Mark Visit No Show"]?.main?.[0]?.[0]?.node, "Trigger No Show Message");
assert.equal(con["Visit Command Router"]?.main?.[0]?.[0]?.node, "Mark Visit Complete");
assert.equal(con["Visit Command Router"]?.main?.[1]?.[0]?.node, "Mark Visit No Show");
assert.equal(con["Visit Command Router"]?.main?.[2]?.[0]?.node, "Mark Visit Rescheduled");

assert.equal(workflow.nodes.length, JSON.parse(fs.readFileSync(source, "utf8")).nodes.length, "node count unchanged");

console.log("OK visit-action-hardening");
console.log("  Process Visit Action has clean JS backrefs and placeholder sanitization");
console.log("  Manual complete/no-show/reschedule nodes preserve wiring and update the right state");
console.log("  No-show command still triggers /webhook/visit-action after resolving the active visit");
