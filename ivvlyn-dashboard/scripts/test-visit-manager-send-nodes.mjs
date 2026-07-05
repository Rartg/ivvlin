#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

const repoRoot = path.resolve(new URL("../..", import.meta.url).pathname);
const source = process.env.VAANI_WORKFLOW_JSON || "/tmp/wf-live-next-cycle.json";
const patched = path.join(os.tmpdir(), `vaani-visit-send-hardened-${process.pid}.json`);

execFileSync(
  "python3",
  [path.join(repoRoot, "ivvlyn-dashboard", "scripts", "patch_visit_manager_send_nodes.py"), source, patched],
  { stdio: "pipe" },
);

const workflow = JSON.parse(fs.readFileSync(patched, "utf8"));
const byName = new Map(workflow.nodes.map((node) => [node.name, node]));
const sendNodes = [
  "Send WhatsApp - 24hr Reminder",
  "Send WhatsApp - 2hr Reminder",
  "Send WhatsApp - No Show",
  "Send WhatsApp - Post Visit",
];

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

function evalExpression(expr, routeJson) {
  const context = {
    $json: {
      content: [{ text: "" }],
    },
    $env: {
      MESSAGING_PROVIDER: "meta",
      INTERAKT_API_KEY: "",
      SSP_WA_PHONE_ID: "",
      WA_PHONE_ID: "",
      SSP_WA_TOKEN: "",
      WA_TOKEN: "",
      SSP_WA_TEMPLATE_LANG: "en",
    },
    $: (name) => {
      assert.equal(name, "Route By Visit Action", `unexpected lookup ${name}`);
      return {
        item: { json: routeJson },
        first: () => ({ json: routeJson }),
      };
    },
    String,
    Number,
    Date,
    JSON,
    RegExp,
    encodeURIComponent,
  };
  return vm.runInNewContext(expressionSource(expr), context, { timeout: 1000 });
}

const routeJson = {
  name: "Visit Lead",
  phone: "6265447844",
  wa_phone_id: "1234567890",
  wa_token: "test-wa-token",
  visit_project_name: "Singapore Miracle",
  visit_scheduled_at: "2026-07-04T05:30:00.000Z",
  next_follow_up: "2026-07-04T05:30:00.000Z",
  maps_url: "https://maps.app.goo.gl/3eH1ySeSxVbbxaVp6",
};

for (const name of sendNodes) {
  const n = node(name);
  const params = n.parameters ?? {};
  const blob = JSON.stringify(params);
  assert.match(blob, /Route By Visit Action/, `${name} must use reachable visit route data`);
  assert.doesNotMatch(blob, /Clean Client Config|Fetch Client Config 1/, `${name} has cross-workflow config refs`);
  assert.match(String(n.notes || ""), /visit manager send nodes v1/, `${name} marker missing`);

  const headers = params.headerParameters?.parameters ?? [];
  const auth = headers.find((h) => h.name === "Authorization")?.value;
  assert.ok(auth, `${name} missing Authorization header`);

  const url = evalExpression(params.url, routeJson);
  const authValue = evalExpression(auth, routeJson);
  const body = evalExpression(params.jsonBody, routeJson);

  assert.equal(url, "https://graph.facebook.com/v18.0/1234567890/messages", `${name} URL`);
  assert.equal(authValue, "Bearer test-wa-token", `${name} auth`);
  assert.equal(body.messaging_product, "whatsapp", `${name} body product`);
  assert.equal(body.to, "916265447844", `${name} normalizes Indian phone`);
  assert.ok(body.template || body.text?.body, `${name} must send template/text`);
}

const con = workflow.connections ?? {};
for (const [send, mark] of [
  ["Send WhatsApp - 24hr Reminder", "Mark Visit - 24hr Sent"],
  ["Send WhatsApp - 2hr Reminder", "Mark Visit - 2hr Sent"],
  ["Send WhatsApp - No Show", "Mark Visit - No Show Sent"],
  ["Send WhatsApp - Post Visit", "Mark Visit - Post Visit Sent"],
]) {
  assert.equal(con[send]?.main?.[0]?.[0]?.node, mark, `${send} must still flow to ${mark}`);
}

console.log("OK visit-manager-send-nodes");
console.log("  Visit reminder sends use Route By Visit Action for URL/auth/body");
console.log("  No cross-workflow Clean Client Config / Fetch Client Config 1 refs remain");
console.log("  Visit send wiring to mark/log/update nodes is preserved");
