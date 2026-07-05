import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const source = process.env.VAANI_WORKFLOW_JSON || "/tmp/wf-live-after-lead-capture-client-persist.json";
assert.ok(fs.existsSync(source), `missing workflow snapshot: ${source}`);

const repoRoot = path.resolve(import.meta.dirname, "..");
const patchedPath = path.join(os.tmpdir(), "vaani-interakt-router-duplicate-guard-test.json");
execFileSync("python3", ["scripts/patch_interakt_router_duplicate_guard.py", source, patchedPath], {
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

function sortDeep(v) {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortDeep(v[k])]));
}

const changedNodes = workflow.nodes
  .filter((n) => JSON.stringify(sortDeep(n)) !== JSON.stringify(sortDeep(beforeNodes.get(n.name))))
  .map((n) => n.name)
  .sort();
const alreadyPatched = node("Vaani Engagement Router").parameters.jsCode.includes(
  "[ivvlyn] interakt router duplicate guard v1",
);
assert.deepEqual(changedNodes, alreadyPatched && JSON.stringify(before).includes("interakt router duplicate guard v1") ? [] : ["Vaani Engagement Router"]);
assert.deepEqual(workflow.connections, before.connections, "patch must not change workflow wiring");

async function runRouter({ hasLead = true, providerId = "wamid-1", http }) {
  const code = node("Vaani Engagement Router").parameters.jsCode;
  const norm = {
    hasLead,
    leadRow: hasLead
      ? {
          id: "lead-uuid-1",
          lead_id: "L-1",
          phone: "916265447844",
          mode: "ai",
          vaani_managed: true,
          primary_source: "ctwa_whatsapp",
        }
      : {},
  };
  const parse = {
    channel: "whatsapp",
    sid: "916265447844",
    text: "Interested in Miracle, send me details #miracle",
    source: "ctwa_whatsapp",
    ad_project: "Miracle",
    messaging_provider: "interakt",
    extra: {
      wamid: providerId,
      interakt_message_id: providerId,
      messaging_provider: "interakt",
    },
  };
  const input = {
    first: () => ({ json: norm }),
    all: () => [{ json: norm }],
  };
  const dollar = (name) => {
    if (name !== "Parse Interakt Inbound") throw new Error(`unexpected ref ${name}`);
    return { first: () => ({ json: parse }), item: { json: parse } };
  };
  const fn = new Function("$input", "$", "$env", `return (async function(){\n${code}\n}).call(this);`);
  return fn.call(
    {
      helpers: {
        httpRequest: http || (async () => []),
      },
    },
    input,
    dollar,
    {
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      SSP_VAANI_MANAGE_ALL_INBOUND: "1",
    },
  );
}

let calls = [];
const duplicateOld = await runRouter({
  http: async (req) => {
    calls.push(req);
    if (req.method === "GET") return [{ id: "message-1" }];
    throw new Error("POST should not be called for older logged duplicate");
  },
});
assert.equal(duplicateOld[0].json.vaani_route, "silent");
assert.equal(duplicateOld[0].json.vaani_gate_reason, "duplicate_provider_message_logged");
assert.equal(calls.length, 1);

calls = [];
const firstExistingReply = await runRouter({
  providerId: "wamid-fresh-existing",
  http: async (req) => {
    calls.push(req);
    if (req.method === "GET") return [];
    if (req.method === "POST") return {};
    throw new Error(`unexpected method ${req.method}`);
  },
});
assert.equal(firstExistingReply[0].json.vaani_route, "incoming_reply");
assert.equal(firstExistingReply[0].json.vaani_gate_reason, "vaani_all_inbound_existing");
assert.equal(calls.length, 2);

const duplicateClaim = await runRouter({
  providerId: "wamid-claimed",
  http: async (req) => {
    if (req.method === "GET") return [];
    const err = new Error("duplicate key value violates unique constraint");
    err.statusCode = 409;
    throw err;
  },
});
assert.equal(duplicateClaim[0].json.vaani_route, "silent");
assert.equal(duplicateClaim[0].json.vaani_gate_reason, "duplicate_provider_message_claim");

calls = [];
const newLead = await runRouter({
  hasLead: false,
  providerId: "wamid-new-lead",
  http: async (req) => {
    calls.push(req);
    return [];
  },
});
assert.equal(newLead[0].json.vaani_route, "lead_capture");
assert.equal(newLead[0].json.vaani_gate_reason, "ctwa_allowlist");
assert.equal(calls.length, 0, "new lead capture must not be blocked by existing-lead duplicate guard");

console.log("OK interakt router duplicate guard");
