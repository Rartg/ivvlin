#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const workflowPath = process.env.VAANI_WORKFLOW_JSON || "assets/Vaani.json";
const workflow = JSON.parse(fs.readFileSync(workflowPath, "utf8"));
const byName = new Map(workflow.nodes.map((node) => [node.name, node]));

const PHONE_LOCAL = "6265447844";
const PHONE_E164_DIGITS = "916265447844";
const FIXED_NOW_ISO = "2026-07-02T07:00:00.000Z"; // 12:30 PM IST, inside business hours.

const stepCases = [
  [1, 5, "whatsapp_properties", "Send WhatsApp - Properties", "Claude - Properties Message"],
  [2, 25, "whatsapp_urgent", "Send WhatsApp - Urgent", "Claude - WhatsApp Urgent"],
  [3, 73, "whatsapp_social_proof", "Send WhatsApp - Social Proof", "Claude - Social Proof"],
  [4, 121, "whatsapp_comparison", "Send WhatsApp - Email Nudge", "Claude - Email Comparison"],
  [5, 193, "whatsapp_breakup", "Send WhatsApp - Breakup", "Claude - Breakup Message"],
  [6, 337, "move_to_cold", null, null],
];

function node(name) {
  const found = byName.get(name);
  assert.ok(found, `${name} missing`);
  return found;
}

function expressionSource(value) {
  const expr = String(value ?? "");
  assert.ok(expr.startsWith("={{"), `not an n8n expression: ${expr.slice(0, 60)}`);
  let inner = expr.slice(3).trim();
  if (inner.endsWith("}}")) inner = inner.slice(0, -2).trim();
  return inner;
}

function fixedDateClass() {
  const RealDate = Date;
  return class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(FIXED_NOW_ISO);
      else super(...args);
    }
    static now() {
      return new RealDate(FIXED_NOW_ISO).getTime();
    }
    static parse(value) {
      return RealDate.parse(value);
    }
    static UTC(...args) {
      return RealDate.UTC(...args);
    }
  };
}

function runSmartAction(lead) {
  const js = node("Smart Action Calculator").parameters.jsCode;
  const inputItems = [{ json: { ...lead } }];
  const context = {
    $input: { all: () => inputItems },
    $env: {
      SSP_FOLLOWUP_TEMPLATES_READY: "true",
      INTERAKT_API_KEY: "test-interakt-key",
    },
    Date: fixedDateClass(),
  };
  return vm.runInNewContext(`(function(){${js}\n})()`, context, { timeout: 1000 })[0].json;
}

function leadForStep(step, hoursAgo) {
  return {
    id: `lead-real-${step}`,
    lead_id: `L-real-${step}`,
    client_id: "client-ssp",
    name: "Real Lead",
    phone: PHONE_LOCAL,
    status: "hot",
    score: 82,
    follow_up_step: step,
    follow_up_paused: false,
    cold_locked: false,
    dnd: false,
    mode: "ai",
    stage: "new",
    created_at: new Date(new Date(FIXED_NOW_ISO).getTime() - hoursAgo * 3600000).toISOString(),
    last_contact_at: new Date(new Date(FIXED_NOW_ISO).getTime() - hoursAgo * 3600000).toISOString(),
    primary_salesperson_phone: "9876543210",
    primary_salesperson_name: "Sales Owner",
    bhk_preference: "3 BHK",
    location_preference: "Indore",
    budget: "flexible",
    source: "test-real-lead-local",
  };
}

function routeFor(calculated) {
  return {
    ...calculated,
    wa_phone_id: "1234567890",
    wa_token: "test-wa-token",
    salesperson: "9876543210",
    primary_salesperson_phone: "9876543210",
    system_prompt: "You are Vaani.",
  };
}

function n8nLookup(routeJson, currentJson, claudeName, claudeText) {
  const values = {
    "Route By Action": { item: { json: routeJson }, first: () => ({ json: routeJson }) },
    "Merge Client Into Lead": { item: { json: routeJson }, first: () => ({ json: routeJson }) },
  };
  if (claudeName) values[claudeName] = { item: { json: { content: [{ text: claudeText }] } }, first: () => ({ json: { content: [{ text: claudeText }] } }) };
  return (name) => {
    const found = values[name];
    assert.ok(found, `unexpected n8n lookup: ${name}`);
    return found;
  };
}

function runExpression(expr, routeJson, currentJson, claudeName, claudeText) {
  const context = {
    $json: currentJson,
    $env: {
      MESSAGING_PROVIDER: "meta",
      SSP_WA_PHONE_ID: "",
      WA_PHONE_ID: "",
      SSP_WA_TOKEN: "",
      WA_TOKEN: "",
      INTERAKT_API_KEY: "",
      INTERAKT_COUNTRY_CODE: "+91",
    },
    $: n8nLookup(routeJson, currentJson, claudeName, claudeText),
    JSON,
    String,
    Array,
    RegExp,
    Error,
    Date: fixedDateClass(),
    Intl,
  };
  return vm.runInNewContext(expressionSource(expr), context, { timeout: 1000 });
}

function authorizationExpression(sendNodeName) {
  const headers = node(sendNodeName).parameters.headerParameters.parameters;
  const auth = headers.find((header) => header.name === "Authorization");
  assert.ok(auth, `${sendNodeName} missing Authorization`);
  return auth.value;
}

for (const [step, hoursAgo, expectedAction, sendNodeName, claudeName] of stepCases) {
  const calculated = runSmartAction(leadForStep(step, hoursAgo));
  assert.equal(calculated.action_needed, expectedAction, `step ${step} action`);
  assert.equal(calculated.phone, PHONE_LOCAL, `step ${step} phone preserved before send`);
  assert.equal(calculated.notify_owner, expectedAction === "move_to_cold" || expectedAction === "whatsapp_breakup");

  const routeJson = routeFor(calculated);
  if (!sendNodeName) {
    assert.equal(calculated.new_step, 7, "cold move must set step 7");
    assert.equal(calculated.set_cold_locked, true, "cold move must lock after cycle completion only");
    continue;
  }

  const sendNode = node(sendNodeName);
  const currentJson =
    sendNodeName === "Send WhatsApp - Email Nudge"
      ? { ...routeJson, wa_nudge_text: "Maine aapke email par comparison bheji hai.", phone: PHONE_LOCAL }
      : { content: [{ text: "Hi Real! Main Vaani hoon, Sarthak Singapore Group se. Site visit arrange kar sakti hoon." }] };

  const url = runExpression(sendNode.parameters.url, routeJson, currentJson, claudeName, currentJson.content?.[0]?.text ?? "");
  const auth = runExpression(authorizationExpression(sendNodeName), routeJson, currentJson, claudeName, currentJson.content?.[0]?.text ?? "");
  const body = runExpression(sendNode.parameters.jsonBody, routeJson, currentJson, claudeName, currentJson.content?.[0]?.text ?? "");

  assert.equal(url, "https://graph.facebook.com/v18.0/1234567890/messages", `${sendNodeName} URL`);
  assert.equal(auth, "Bearer test-wa-token", `${sendNodeName} auth`);
  assert.equal(body.messaging_product, "whatsapp", `${sendNodeName} body product`);
  assert.equal(body.to, PHONE_E164_DIGITS, `${sendNodeName} must send to normalized real lead phone`);
  assert.ok(body.text?.body || body.template, `${sendNodeName} must have message body`);
}

for (const blocked of [
  { follow_up_paused: true, label: "paused" },
  { dnd: true, label: "dnd" },
  { cold_locked: true, label: "cold_locked" },
  { mode: "human", label: "human" },
  { stage: "site_visit_booked", label: "site_visit_booked" },
  { stage: "site_visit_completed", label: "site_visit_completed" },
]) {
  const result = runSmartAction({ ...leadForStep(2, 48), ...blocked });
  assert.equal(result.action_needed, "none", `${blocked.label} should not auto-send`);
  assert.equal(result.set_cold_locked, false, `${blocked.label} should not newly cold-lock`);
}

console.log("OK real lead follow-up local dry run: 6265447844");
console.log("  Steps 1-5 generated sendable WhatsApp payloads to 916265447844");
console.log("  Step 6 cold-locks only after the completed cycle threshold");
console.log("  Paused/DND/human/booked/completed leads do not auto-send and are not newly cold-locked");
