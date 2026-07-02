import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workflowPath = path.resolve(__dirname, "../../assets/Vaani.json");
const workflow = JSON.parse(fs.readFileSync(workflowPath, "utf8"));

function node(name) {
  const n = workflow.nodes.find((item) => item.name === name);
  assert.ok(n, `missing workflow node: ${name}`);
  return n;
}

function normalizePhone(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) digits = `91${digits}`;
  while (digits.startsWith("0") && digits.length > 10) digits = digits.replace(/^0+/, "");
  return { digits, display: digits ? `+${digits}` : "" };
}

function phoneVariants(raw) {
  const { digits } = normalizePhone(raw);
  const variants = new Set();
  if (digits) {
    variants.add(digits);
    variants.add(`+${digits}`);
    if (digits.startsWith("91") && digits.length > 10) variants.add(digits.slice(2));
  }
  const rawTrim = String(raw || "").trim();
  if (rawTrim) variants.add(rawTrim);
  return [...variants].filter(Boolean);
}

function dedupFilter(raw, clientId = "ssp-client") {
  const variants = phoneVariants(raw);
  const orExpr = variants.map((v) => `phone.eq.${encodeURIComponent(v)}`).join(",");
  return `and=(or(${orExpr}),client_id.eq.${encodeURIComponent(clientId)})`;
}

assert.deepEqual(normalizePhone("98765 43210"), {
  digits: "919876543210",
  display: "+919876543210",
});

const variants = phoneVariants("+91 98765 43210");
assert.ok(variants.includes("+919876543210"));
assert.ok(variants.includes("919876543210"));
assert.ok(variants.includes("9876543210"));

const filter = dedupFilter("9876543210");
assert.ok(filter.includes("phone.eq.%2B919876543210"));
assert.ok(filter.includes("phone.eq.919876543210"));
assert.ok(filter.includes("phone.eq.9876543210"));
assert.ok(filter.includes("client_id.eq.ssp-client"));

assert.match(node("Normalize Lead Data").parameters.jsCode, /phone: normalizedPhone\.display/);
assert.match(node("Persist Lead - Supabase").parameters.jsonBody, /phone: \(\(\$json\.phone/);
assert.match(node("Build Dedup Filter").parameters.jsCode, /variants\.add\('\+' \+ d\)/);
assert.match(node("Build Dedup Filter").parameters.jsCode, /variants\.add\(d\.slice\(2\)\)/);
assert.match(node("Update Duplicate in Supabase").parameters.url, /existing_lead_id/);
assert.match(node("Check Zoho Lead in Supabase").parameters.url, /orExpr/);
assert.match(node("Check Zoho Push Lead in Supabase").parameters.url, /orExpr/);

console.log("OK vaani phone dedup workflow guards");
