import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const source = "/tmp/vaani-live-after-phone-dedup.json";
assert.ok(fs.existsSync(source), "missing live workflow snapshot at /tmp/vaani-live-after-phone-dedup.json");

const patched = path.join(os.tmpdir(), "vaani-lead-capture-hardened-test.json");
execFileSync("python3", ["scripts/patch_lead_capture_hardening.py", source, patched], {
  cwd: path.resolve(import.meta.dirname, ".."),
  stdio: "pipe",
});

const workflow = JSON.parse(fs.readFileSync(patched, "utf8"));
const nodes = new Map(workflow.nodes.map((node) => [node.name, node]));
const node = (name) => {
  const n = nodes.get(name);
  assert.ok(n, `missing node: ${name}`);
  return n;
};

function normalizePhone(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 14 && digits.startsWith("9191")) digits = digits.slice(2);
  if (digits.length === 10 && /^[6-9]/.test(digits)) digits = `91${digits}`;
  while (digits.startsWith("0") && digits.length > 10) digits = digits.replace(/^0+/, "");
  return {
    digits,
    display: digits ? `+${digits}` : "",
  };
}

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
  return fn.call(
    {
      helpers: {
        httpRequest: async (req) => ({
          ok: true,
          dry_run_request: req,
        }),
      },
    },
    input,
    dollar,
    env,
  );
}

assert.deepEqual(normalizePhone("9109161927"), {
  digits: "919109161927",
  display: "+919109161927",
});
assert.deepEqual(normalizePhone("+91919109161927"), {
  digits: "919109161927",
  display: "+919109161927",
});

const realLeadLike = {
  name: "Nitnam Singh",
  phone: "+91919109161927",
  source: "meta_ads",
  message: "Interested in Singapore Miracle brochure",
  client_id: "370d4053-be24-4368-8f8b-68d8d9da4b03",
  channel: "whatsapp",
};

const normalizedLead = (await runCodeNode("Normalize Lead Data", realLeadLike))[0].json;
assert.equal(normalizedLead.phone, "+919109161927");
assert.equal(normalizedLead.phone_digits, "919109161927");
assert.equal(normalizedLead.name, "Nitnam Singh");

const phoneIf = node("If").parameters.conditions.conditions[0];
assert.equal(phoneIf.leftValue, "={{ (($json.phone || '') + '').trim() }}");
assert.deepEqual(phoneIf.operator, { type: "string", operation: "notEquals" });

assert.match(node("Dedup Lead Capture").parameters.jsCode, /phone\.length === 14/);
assert.match(node("Normalize Phone").parameters.jsCode, /digits\.length === 14/);
assert.match(node("Normalize Lead Data").parameters.jsCode, /digits\.length === 14/);

for (const name of [
  "Notify Salesperson via WhatsApp",
  "Send Intro Video Link",
  "Send WhatsApp to Lead",
]) {
  const auth = node(name).parameters.headerParameters.parameters.find((h) => h.name === "Authorization");
  assert.ok(auth, `${name} missing Authorization header`);
  assert.match(auth.value, /Clean Client Config/);
  assert.match(auth.value, /Fetch Client Config 1/);
  assert.match(auth.value, /try \{/);
}

assert.equal(node("Send Instagram Welcome").type, "n8n-nodes-base.code");
assert.match(node("Send Instagram Welcome").parameters.jsCode, /social_welcome_skipped/);
assert.match(node("Send Instagram Welcome").parameters.jsCode, /META_PAGE_ACCESS_TOKEN/);
assert.match(node("Send Instagram Welcome").parameters.jsCode, /graph\.facebook\.com\/v18\.0\/me\/messages/);

const brochure = node("Send Brochure via WhatsApp").parameters.jsCode;
assert.match(brochure, /try \{ ext = \$\('Extract Phone Number'\)/);
assert.match(brochure, /bg\.phone \|\| lead\.phone \|\| lead\.phone_digits/);
assert.match(brochure, /has_to/);

const brochureResult = (await runCodeNode(
  "Send Brochure via WhatsApp",
  {
    phone: "+91919109161927",
    primary_project_name: "Singapore Miracle",
  },
  {
    "Clean Client Config": {
      whatsapp_access_token: "test-token",
      whatsapp_phone_id: "12345",
    },
    "Brochure Gate": {
      phone: "+91919109161927",
      brochure_url_to_send: "https://example.com/brochure.pdf",
      primary_project_name: "Singapore Miracle",
    },
  },
))[0].json;
assert.equal(brochureResult.brochure_link_sent, true);
assert.equal(brochureResult.dry_run_request.body.to, "919109161927");

const socialSkipped = (await runCodeNode(
  "Send Instagram Welcome",
  {},
  {
    "Clean Client Config": {},
    "Normalize Lead Data": {
      instagram_psid: "IG-PSID-1",
      name: "No Phone Lead",
    },
    "Detect Language": {
      content: [{ text: "Thanks, our team will contact you." }],
    },
  },
))[0].json;
assert.equal(socialSkipped.social_welcome_skipped, true);
assert.equal(socialSkipped.social_welcome_reason, "missing_meta_page_token");

const exactLeadPhoneLookups = workflow.nodes.filter((n) =>
  String(n.parameters?.url || "").includes("/rest/v1/leads?phone=eq"),
);
assert.equal(exactLeadPhoneLookups.length, 0);

console.log("OK lead capture hardening");
