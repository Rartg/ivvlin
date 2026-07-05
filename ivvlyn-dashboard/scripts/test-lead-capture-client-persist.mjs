import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const source = process.env.VAANI_WORKFLOW_JSON || "/tmp/wf-live-after-visit-send-hardening.json";
assert.ok(fs.existsSync(source), `missing workflow snapshot: ${source}`);

const repoRoot = path.resolve(import.meta.dirname, "..");
const patchedPath = path.join(os.tmpdir(), "vaani-lead-capture-client-persist-test.json");
execFileSync("python3", ["scripts/patch_lead_capture_client_persist.py", source, patchedPath], {
  cwd: repoRoot,
  stdio: "pipe",
});

const before = JSON.parse(fs.readFileSync(source, "utf8"));
const workflow = JSON.parse(fs.readFileSync(patchedPath, "utf8"));
const beforeNodes = new Map(before.nodes.map((node) => [node.name, node]));
const nodes = new Map(workflow.nodes.map((node) => [node.name, node]));
const node = (name) => {
  const n = nodes.get(name);
  assert.ok(n, `missing node: ${name}`);
  return n;
};

const OLD_CLIENT_ID = "1afe3351-fcc2-4aec-ba14-3b02666cddbb";
const SSP_CLIENT_ID = "370d4053-be24-4368-8f8b-68d8d9da4b03";

function stable(value) {
  const sortDeep = (v) => {
    if (Array.isArray(v)) return v.map(sortDeep);
    if (!v || typeof v !== "object") return v;
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortDeep(v[k])]));
  };
  return JSON.stringify(sortDeep(value));
}

const changedNodes = workflow.nodes
  .filter((n) => stable(n) !== stable(beforeNodes.get(n.name)))
  .map((n) => n.name)
  .sort();
const expectedChangedNodes = [
  "Normalize Lead Data",
  "Persist Lead - Supabase",
  "Prep Persist Lead Request",
];
const sourceWasAlreadyPatched = !JSON.stringify(before).includes(OLD_CLIENT_ID);
assert.deepEqual(changedNodes, sourceWasAlreadyPatched ? [] : expectedChangedNodes);
assert.deepEqual(workflow.connections, before.connections, "patch must not change workflow wiring");

for (const name of changedNodes) {
  assert.doesNotMatch(JSON.stringify(node(name)), new RegExp(OLD_CLIENT_ID));
}

assert.match(node("Normalize Lead Data").parameters.jsCode, new RegExp(SSP_CLIENT_ID));
assert.match(node("Prep Persist Lead Request").parameters.jsCode, new RegExp(SSP_CLIENT_ID));
assert.equal(node("Persist Lead - Supabase").parameters.jsonBody, "={{ JSON.stringify($json.persist_body) }}");
assert.equal(node("Persist Lead - Supabase").parameters.method, "={{ $json.persist_method || 'POST' }}");
assert.equal(
  node("Persist Lead - Supabase").parameters.url,
  "={{ $json.persist_url || ($env.SUPABASE_URL + '/rest/v1/leads') }}",
);

async function runCodeNode(name, inputJson, refs = {}, env = {}) {
  const code = node(name).parameters.jsCode;
  const input = {
    all: () => [{ json: inputJson }],
    first: () => ({ json: inputJson }),
  };
  const dollar = (nodeName) => {
    if (!(nodeName in refs)) throw new Error(`missing ref ${nodeName}`);
    return {
      first: () => ({ json: refs[nodeName] }),
      item: { json: refs[nodeName] },
    };
  };
  const fn = new Function("$input", "$", "$env", `return (async function(){\n${code}\n}).call(this);`);
  return fn(input, dollar, env);
}

const inboundLead = {
  name: "Harshit Test Lead",
  phone: "6265447844",
  source: "ctwa_whatsapp",
  message: "Interested in Miracle, send me details #miracle",
  channel: "whatsapp",
};

const normalized = (await runCodeNode("Normalize Lead Data", inboundLead, {}, {}))[0].json;
assert.equal(normalized.phone, "+916265447844");
assert.equal(normalized.phone_digits, "916265447844");
assert.equal(normalized.client_id, SSP_CLIENT_ID);
assert.equal(normalized.name, "Harshit Test Lead");

const prepared = (await runCodeNode(
  "Prep Persist Lead Request",
  normalized,
  {
    "Vaani Engagement Router": {
      text: inboundLead.message,
      source: "ctwa_whatsapp",
      ctwa_matched: true,
    },
  },
  {
    SUPABASE_URL: "https://example.supabase.co",
  },
))[0].json;

assert.equal(prepared.persist_method, "POST");
assert.equal(prepared.persist_url, "https://example.supabase.co/rest/v1/leads");
assert.equal(prepared.persist_body.client_id, SSP_CLIENT_ID);
assert.equal(prepared.persist_body.phone, "916265447844");
assert.equal(prepared.persist_body.primary_project_name, "Singapore Miracle");
assert.equal(prepared.persist_body.property_interest, "Singapore Miracle");
assert.equal(prepared.persist_body.vaani_managed, true);
assert.equal(prepared.persist_body.channel, "whatsapp");

const persistBody = JSON.parse(JSON.stringify(prepared.persist_body));
assert.equal(persistBody.client_id, SSP_CLIENT_ID);
assert.ok(persistBody.lead_id);

console.log("OK lead capture client persist");
