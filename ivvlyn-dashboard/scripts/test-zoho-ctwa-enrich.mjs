#!/usr/bin/env node
/** Node runner for CTWA Zoho enrich tests (invoked from test-zoho-ctwa-enrich.py). */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TextEncoder, TextDecoder } from "node:util";

const root = dirname(fileURLToPath(import.meta.url));
const mode = process.argv[2] || "pipeline";
const secret = process.argv[3] || "test-interakt-webhook-secret-value";

const resolveSrc = readFileSync(join(root, "ctwa_project_resolve.js"), "utf8");
const forwardSrc = readFileSync(join(root, "zoho_webhook_forward.js"), "utf8");
const sandbox = {
  console,
  Buffer,
  TextEncoder,
  TextDecoder,
  atob: globalThis.atob,
  crypto: globalThis.crypto,
};
const vm = await import("node:vm");
vm.runInNewContext(`${resolveSrc}\n${forwardSrc}`, sandbox);
const { resolveCtwaProjectDisplay, enrichInteraktBodyForZoho, signInteraktBody, buildInteraktBody, extractSecretFromInteraktApiKey } = sandbox;

const cases = [
  [
    "Intrested in Riyasat Mahal, Share the brochure and location #Riyasat Mahal",
    "Riyasat Mahal",
  ],
  ["Interested in Maharaja, send me details #Maharaja", "Maharaja"],
  [
    "Interested in Oracle city, send me details #Oracle city",
    "Oracle City",
  ],
  ["Interested in Marina, send me details #marina", "Singapore Marina"],
  ["Interested in Miracle, send me details #miracle", "Singapore Miracle"],
  ["Interested in One Street, send me details #onestreet", "Singapore One Street"],
  ["Interested in Grand Virasat township", "The Grand Virasat"],
];

function baseBody(msg) {
  return {
    type: "message_received",
    data: {
      customer: {
        channel_phone_number: "9876543210",
        traits: { name: "CTWA Lead", phone: "9876543210" },
      },
      message: {
        id: "msg-" + Math.random().toString(36).slice(2, 10),
        message: msg,
        meta_data: { source_type: "ad" },
      },
    },
  };
}

const failures = [];

if (mode === "syntax") {
  try {
    new Function(`${resolveSrc}\n${forwardSrc}\nreturn 1;`);
  } catch (e) {
    failures.push(`syntax: ${e.message}`);
  }
}

if (mode === "pipeline") {
  for (const [msg, expected] of cases) {
    const project = resolveCtwaProjectDisplay({ message: msg, text: msg });
    if (project !== expected) {
      failures.push(`resolve: ${JSON.stringify(msg)} => ${project} (want ${expected})`);
      continue;
    }
    const body = baseBody(msg);
    const out = enrichInteraktBodyForZoho(body, project);
    if (!out.enriched) {
      failures.push(`enrich not applied for ${expected}`);
      continue;
    }
    const parsed = JSON.parse(out.bodyStr);
    const traits = parsed.data.customer.traits;
    if (traits.project !== expected) failures.push(`traits.project ${traits.project} != ${expected}`);
    if (traits.property_interest !== expected) {
      failures.push(`traits.property_interest mismatch for ${expected}`);
    }
    const text = String(parsed.data.message.message || "");
    if (!/\bInterested in\b/i.test(text)) failures.push(`message missing Interested in for ${expected}`);
    if (!text.toLowerCase().includes(expected.toLowerCase())) {
      failures.push(`message missing canonical project for ${expected}`);
    }
    const sig = await signInteraktBody(out.bodyStr, secret);
    if (!sig.startsWith("sha256=") || sig.length < 20) {
      failures.push(`bad signature for ${expected}: ${sig}`);
    }
  }

  const organic = enrichInteraktBodyForZoho(baseBody("What is the price per sqft?"), "");
  if (organic.enriched) failures.push("organic should not enrich");

  const unknown = resolveCtwaProjectDisplay({ message: "Hi there" });
  if (unknown !== "") failures.push("unknown should resolve empty");
  const unknownEnrich = enrichInteraktBodyForZoho(baseBody("Hi there"), "");
  if (unknownEnrich.enriched) failures.push("unknown should not enrich");

  const rawStr = JSON.stringify(baseBody(cases[0][0]));
  const fromStr = enrichInteraktBodyForZoho(rawStr, cases[0][1]);
  if (!fromStr.enriched) failures.push("string body enrich failed");

  const already = baseBody("Interested in Maharaja #maharaja");
  const noDup = enrichInteraktBodyForZoho(already, "Maharaja");
  const noDupText = JSON.parse(noDup.bodyStr).data.message.message;
  const count = (noDupText.match(/Interested in Maharaja/gi) || []).length;
  if (count > 2) failures.push(`duplicate canonical append: ${noDupText}`);

  const built = buildInteraktBody(
    { message: cases[0][0], name: "CTWA Lead", phone: "919876543210" },
    { source: "ctwa_whatsapp", defaultProject: cases[0][1] },
  );
  if (built.bodyObj.data.customer.traits.project !== cases[0][1]) {
    failures.push("buildInteraktBody traits.project missing");
  }

  const fakeKey = Buffer.from("api.interakt.ai:test-secret-key-12345").toString("base64");
  if (extractSecretFromInteraktApiKey(fakeKey) !== "test-secret-key-12345") {
    failures.push("extractSecretFromInteraktApiKey basic-auth failed");
  }
  const interaktStyle = Buffer.from("n-P0FrbDA8TxpEX-secret-trailing-colon:").toString("base64");
  if (extractSecretFromInteraktApiKey(interaktStyle) !== "n-P0FrbDA8TxpEX-secret-trailing-colon") {
    failures.push("extractSecretFromInteraktApiKey trailing-colon failed");
  }
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`OK zoho ctwa enrich ${mode}`);
