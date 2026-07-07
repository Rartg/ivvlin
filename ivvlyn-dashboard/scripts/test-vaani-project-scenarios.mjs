/**
 * Multi-project Vaani reply scenarios — brochure, map, location, multi-turn, mobile layout.
 * Run: node scripts/test-vaani-project-scenarios.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const root = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const guards = require("./vaani-inbound-guards.js");

const src = readFileSync(join(root, "parse-enhanced-reply-minimal.js"), "utf8");
const part1 = src.split("let response = $input.first().json")[0];
const fnStart = src.indexOf("function formatSpPhone");
const fnEnd = src.indexOf("text = stripLeadingPlannerMonologue");
const fn = new Function(
  `${part1}${src.slice(fnStart, fnEnd)}; return {
    polishWhatsAppLayout, buildMandatoryAssetReply, enforceProjectLocation,
    enforceSiteVisitDetailsBundle, enforceCallIntentReply, applyBrevityAndDedupe,
    isVisitDetailsBundleTurn, enforceProjectMedia, enforceProjectSalesperson,
    alignLeadSalespersonWithThread, alignLeadProjectWithReply, applyProjectAssetsToLead,
    inferActiveProjectSlug, stripMisalignedProjectMedia, swapWrongSalespersonPhonesInText,
    fixBrokenUrls, countDistinctBrochureUrls, applyCustomerRequestedProjectFromInbound,
    enforceNoPricePolicy,
  };`,
);

const {
  polishWhatsAppLayout,
  buildMandatoryAssetReply,
  enforceProjectLocation,
  enforceSiteVisitDetailsBundle,
  enforceCallIntentReply,
  applyBrevityAndDedupe,
  isVisitDetailsBundleTurn,
  enforceProjectMedia,
  enforceProjectSalesperson,
  alignLeadSalespersonWithThread,
  alignLeadProjectWithReply,
  applyProjectAssetsToLead,
  inferActiveProjectSlug,
  stripMisalignedProjectMedia,
  swapWrongSalespersonPhonesInText,
  fixBrokenUrls,
  countDistinctBrochureUrls,
  applyCustomerRequestedProjectFromInbound,
  enforceNoPricePolicy,
} = fn();

function runPipeline(raw, lead, threadNorm, threadMsgCount) {
  let text = String(raw || "").trim();
  lead = applyCustomerRequestedProjectFromInbound(lead, threadNorm);
  lead = alignLeadProjectWithReply(lead, text, threadNorm);
  lead = alignLeadSalespersonWithThread(lead, text, threadNorm);
  text = swapWrongSalespersonPhonesInText(text, lead);
  const activeSlug = inferActiveProjectSlug(text, threadNorm, lead);
  text = stripMisalignedProjectMedia(text, lead, activeSlug);
  lead = activeSlug ? applyProjectAssetsToLead(lead, activeSlug) : lead;
  text = enforceProjectMedia(text, lead, threadNorm);
  text = enforceProjectLocation(text, lead);
  const visitBundleTurn = isVisitDetailsBundleTurn(lead, threadNorm, text);
  text = applyBrevityAndDedupe(text, lead, threadNorm, threadMsgCount);
  text = fixBrokenUrls(text);
  if (visitBundleTurn) text = enforceSiteVisitDetailsBundle(text, lead);
  text = enforceProjectSalesperson(text, lead, threadNorm);
  text = enforceCallIntentReply(text, lead);
  text = enforceNoPricePolicy(text, lead, threadNorm);
  if (!String(text || "").trim()) {
    text = buildMandatoryAssetReply(lead, threadNorm) || "";
    text = enforceNoPricePolicy(text, lead, threadNorm);
  }
  text = polishWhatsAppLayout(text, lead);
  return { text, visitBundleTurn, activeSlug };
}

const ORACLE_BROCHURE =
  "https://drive.google.com/file/d/1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM/view?usp=sharing";
const ORACLE_MAP = "https://maps.app.goo.gl/1t9YakrLZu9JdJKL7";
const MIRACLE_BROCHURE =
  "https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing";
const MIRACLE_MAP = "https://maps.app.goo.gl/3eH1ySeSxVbbxaVp6";
const ONE_STREET_BROCHURE =
  "https://drive.google.com/file/d/1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW/view?usp=sharing";

const PROJECTS = {
  oracle: {
    name: "Rahul",
    stage: "contacted",
    primary_project_name: "Singapore Oracle City",
    primary_brochure_url: ORACLE_BROCHURE,
    primary_map_link: ORACLE_MAP,
    primary_location_text: "Rau Bypass, Indore",
    primary_salesperson_name: "Pooja Sharma",
    primary_salesperson_phone: "917471170193",
  },
  miracle: {
    name: "Vivek",
    stage: "contacted",
    brochure_sent: true,
    primary_project_name: "Singapore Miracle",
    primary_brochure_url: MIRACLE_BROCHURE,
    primary_map_link: MIRACLE_MAP,
    primary_location_text: "Navlakha Square, Indore",
    primary_salesperson_name: "Nayan Vagrecha",
    primary_salesperson_phone: "917471185956",
  },
  marina: {
    name: "Priya",
    stage: "contacted",
    primary_project_name: "Singapore Marina",
    primary_brochure_url:
      "https://drive.google.com/file/d/1ktab6kgQSJqD2nFhlKThlQB6p-j7m5YN/view?usp=sharing",
    primary_map_link: "https://maps.app.goo.gl/example-marina",
    primary_location_text: "Vijay Nagar, Indore",
    primary_salesperson_name: "Pooja Joshi",
    primary_salesperson_phone: "917471170193",
  },
  oneStreet: {
    name: "Amit",
    stage: "contacted",
    primary_project_name: "Singapore One Street",
    primary_brochure_url: ONE_STREET_BROCHURE,
    primary_map_link: "https://maps.app.goo.gl/example-one-street",
    primary_location_text: "LIG Square, Indore",
    primary_salesperson_name: "Pooja Sharma",
    primary_salesperson_phone: "917471170193",
  },
};

function assertValidUrl(text, url) {
  assert.ok(text.includes(url.replace(/\s/g, "")), `missing URL ${url.slice(0, 40)}… in:\n${text}`);
  assert.doesNotMatch(text, /drive\.\s+google|maps\.\s+app/, "broken URL spacing");
}

function assertMobileLayout(text) {
  assert.doesNotMatch(text, /https?:\/\/\S+\S{80,}/, "URL should be on its own line");
  if (/specialist/i.test(text)) {
    assert.match(text, /\*[^*]+\*/, "specialist name should be bold");
  }
  if (/\+91/.test(text)) {
    assert.match(text, /📞|^\s*\+91/m, "phone should have 📞 or own line");
  }
}

const results = [];

function scenario(label, fn) {
  try {
    const detail = fn();
    results.push({ label, ok: true, detail });
    console.log(`  ✓ ${label}`);
    if (detail?.preview) console.log(`      ${detail.preview.split("\n").join("\n      ")}`);
  } catch (err) {
    results.push({ label, ok: false, error: err.message });
    console.error(`  ✗ ${label}`);
    console.error(`    ${err.message}`);
  }
}

console.log("=== Vaani multi-project scenario tests ===\n");

// --- Oracle ---
scenario("Oracle: brochure request", () => {
  const lead = { ...PROJECTS.oracle, message_body: "Brochure bhej do" };
  const out = buildMandatoryAssetReply(lead, "");
  const text = polishWhatsAppLayout(out, lead);
  assert.match(text, /brochure|Oracle/i);
  assertValidUrl(text, ORACLE_BROCHURE);
  return { preview: text };
});

scenario("Oracle: map/location request", () => {
  const lead = { ...PROJECTS.oracle, message_body: "Location bhej do" };
  const raw = "Bilkul Rahul! Yeh raha project location.";
  const text = polishWhatsAppLayout(enforceProjectLocation(raw, lead), lead);
  assertValidUrl(text, ORACLE_MAP);
  assert.match(text, /Rau Bypass/i);
  assertMobileLayout(text);
  return { preview: text };
});

scenario("Oracle: 3-turn site visit (no ignore)", () => {
  let thread = "Customer: Interested in Oracle City #oraclecity\nVaani: Brochure sent.";
  const lead0 = { ...PROJECTS.oracle, message_body: "Plot size kya hai?" };
  const t1 = runPipeline(
    "Oracle City mein multiple plot sizes hain. Aap kitne sq ft ka plot dekh rahe ho?",
    lead0,
    thread,
    2,
  );
  assert.ok(t1.text.length > 10, "turn 1 should reply");
  thread += `\nCustomer: ${lead0.message_body}\nVaani: ${t1.text}`;

  const lead1 = { ...PROJECTS.oracle, message_body: "1200 sq ft" };
  const t2 = runPipeline(
    "1200 sq ft plots available hain Rau Bypass par. Budget range kya hai?",
    lead1,
    thread,
    4,
  );
  assert.match(t2.text, /\*1200 sq ft\*/);
  thread += `\nCustomer: ${lead1.message_body}\nVaani: ${t2.text}`;

  const lead2 = { ...PROJECTS.oracle, message_body: "Site visit karna hai weekend" };
  const t3 = runPipeline(
    "Perfect Rahul! Weekend visit ke liye main slot fix kar deti hoon. Weekday ya weekend prefer karenge?",
    lead2,
    thread,
    6,
  );
  assert.ok(t3.text.length > 10, "turn 3 must not be empty");
  assertValidUrl(t3.text, ORACLE_MAP);
  assert.match(t3.text, /Grand Virasat|Oracle City|Rau Bypass/i);
  assertMobileLayout(t3.text);
  return { preview: t3.text };
});

scenario("Oracle: Call intent → specialist phone", () => {
  const lead = { ...PROJECTS.oracle, message_body: "Call" };
  const text = polishWhatsAppLayout(enforceCallIntentReply("", lead), lead);
  assert.match(text, /\*Pooja Sharma\*/);
  assert.match(text, /74711\s*70193/);
  assertMobileLayout(text);
  return { preview: text };
});

// --- Miracle ---
scenario("CRITICAL: Virasat pitch must NOT attach Miracle map/Nayan", () => {
  const miracleLead = {
    name: "Customer",
    stage: "contacted",
    primary_project_name: "Singapore Miracle",
    primary_brochure_url:
      "https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing",
    primary_map_link: "https://maps.app.goo.gl/3eH1ySeSxVbbxaVp6",
    primary_location_text: "Navlakha, Indore, near Navlakha Square",
    primary_salesperson_name: "Nayan Vagrecha",
    primary_salesperson_phone: "917471185956",
    message_body: "Site visit kab kar sakte ho?",
  };
  const thread = [
    "Customer: Kanadiya side plot chahiye 80 lakh budget emerald heights school ke paas",
    "Vaani: Miracle commercial options...",
    "Customer: Site visit kab kar sakte ho?",
  ].join("\n");
  const claudeReply =
    "Bilkul! 😊 Kanadiya side mein hamare paas **The Grand Virasat** hai — 200 acres ka premium plotted township, 4,000, 8,000, aur 12,000 sq ft ke plots mein. Aapka Kanadiya preference, emerald heights school ke paas, aur 80 lakh budget — yeh perfect fit ho sakta hai. Aap The Grand Virasat dekh kar phir decide kar sakte ho. Kab site visit kar sakte ho?";
  const { text, visitBundleTurn } = runPipeline(claudeReply, miracleLead, thread, 4);
  assert.ok(visitBundleTurn, "visit bundle expected");
  assert.match(text, /Grand Virasat/i);
  assert.match(text, /Balya Kheda|AB Bypass|Emerald Heights/i);
  assert.doesNotMatch(text, /Singapore Miracle/i, "must not label bundle as Miracle");
  assert.doesNotMatch(text, /Navlakha/i, "must not use Miracle Navlakha location");
  assert.doesNotMatch(text, /3eH1ySeSxVbbxaVp6/, "must not attach Miracle map URL");
  assert.match(text, /Sunita/i);
  assert.match(text, /96443\s*25000/);
  assert.doesNotMatch(text, /Pooja Joshi|Pooja Sharma/i);
  return { preview: text };
});

scenario("Miracle: flat + floor highlight", () => {
  const lead = { ...PROJECTS.miracle, message_body: "335 SqFt ground floor" };
  const raw =
    "Miracle mein 335SqFt shops ground floor par available hain. Prime visibility aur footfall milti hai.";
  const text = polishWhatsAppLayout(raw, lead);
  assert.match(text, /\*335 sq ft\*/i);
  assert.match(text, /\*ground floor\*/i);
  assert.ok(text.includes("\n"), "sentences should break to new lines");
  return { preview: text };
});

scenario("Miracle visit bundle keeps Miracle map when reply is Miracle", () => {
  const lead = { ...PROJECTS.miracle, message_body: "Site visit weekend" };
  const thread = "Customer: Shop 50 lacs\nVaani: budget noted";
  const { text } = runPipeline(
    "Weekend visit perfect hai Singapore Miracle par. Kab free ho?",
    lead,
    thread,
    4,
  );
  assert.match(text, /Navlakha|Miracle/i);
  assert.match(text, /3eH1ySeSxVbbxaVp6/);
  assert.match(text, /Nayan Vagrecha/i);
  return { preview: text.slice(0, 200) };
});

scenario("Oracle cross-sell from Miracle thread uses Oracle location not Navlakha", () => {
  const lead = {
    ...PROJECTS.miracle,
    message_body: "Oracle city visit",
  };
  const { text } = runPipeline(
    "Singapore Oracle City bhi acha option hai Rau Bypass par. Site visit karenge?",
    lead,
    "Customer: plots\nVaani: options",
    3,
  );
  assert.match(text, /Oracle|Rau Bypass/i);
  assert.doesNotMatch(text, /Navlakha/i);
  assert.doesNotMatch(text, /3eH1ySeSxVbbxaVp6/);
  return { preview: text.slice(0, 180) };
});

scenario("Oracle visit uses Nandan Kumar not Nayan", () => {
  const lead = {
    ...PROJECTS.miracle,
    message_body: "Oracle visit",
  };
  const { text } = runPipeline(
    "Singapore Oracle City site visit karenge?",
    lead,
    "Customer: plots",
    3,
  );
  assert.match(text, /Nandan Kumar/i);
  assert.match(text, /74711\s*73293/);
  assert.doesNotMatch(text, /Nayan Vagrecha/i);
  return { preview: text.slice(0, 180) };
});

scenario("Miracle: location + map bundle on visit", () => {
  const lead = { ...PROJECTS.miracle, message_body: "Site visit weekend" };
  const thread =
    "Customer: Shop\nVaani: Showroom?\nCustomer: 50 Lacs\nVaani: Visit kar sakte ho?";
  const { text, visitBundleTurn } = runPipeline(
    "Weekend visit perfect hai. Kab aap free ho?",
    lead,
    thread,
    6,
  );
  assert.ok(visitBundleTurn, "should trigger visit bundle");
  assertValidUrl(text, MIRACLE_MAP);
  assert.match(text, /\*Nayan Vagrecha\*/);
  assert.match(text, /74711\s*85956/);
  assertMobileLayout(text);
  return { preview: text };
});

scenario("Miracle: multi-turn replies not suppressed", () => {
  const thread = [
    "Customer: Brochure",
    "Vaani: brochure link",
    "Customer: Map bhej do",
    "Customer: Call bhi karwa do",
  ].join("\n");
  const mapLead = { ...PROJECTS.miracle, message_body: "Map bhej do" };
  const mapOut = polishWhatsAppLayout(buildMandatoryAssetReply(mapLead, thread), mapLead);
  assertValidUrl(mapOut, MIRACLE_MAP);

  const callLead = { ...PROJECTS.miracle, message_body: "Call" };
  const callOut = polishWhatsAppLayout(enforceCallIntentReply("", callLead), callLead);
  assert.match(callOut, /74711\s*85956/);

  const brochureLead = { ...PROJECTS.miracle, message_body: "Brochure bhej do" };
  const brochureOut = buildMandatoryAssetReply(brochureLead, thread);
  assertValidUrl(brochureOut, MIRACLE_BROCHURE);
  return { preview: "Map, call, brochure — all replied" };
});

// --- Marina ---
scenario("Marina: brochure URL intact", () => {
  const lead = { ...PROJECTS.marina, message_body: "Details chahiye" };
  const out = polishWhatsAppLayout(
    enforceProjectMedia("", lead, "") || buildMandatoryAssetReply(lead, ""),
    lead,
  );
  assertValidUrl(out, PROJECTS.marina.primary_brochure_url);
  return { preview: out.slice(0, 120) };
});

scenario("Marina: site visit bundle includes map", () => {
  const lead = { ...PROJECTS.marina, message_body: "Site visit karna hai weekend" };
  const out = runPipeline(
    "Weekend site visit perfect hai.\n\n📍 Singapore Marina\nVijay Nagar, Indore\n\nHamare specialist *Pooja Joshi* site par milenge.\n\n📞 +91 74711 70193",
    lead,
    "Customer: Interested in Marina #marina\nVaani: Brochure sent",
    2,
  ).text;
  assert.match(out, /4NjiLyUgbNYUACey7/);
  assert.match(out, /Pooja Joshi/);
  return { preview: out.slice(0, 160) };
});

// --- One Street ---
scenario("One Street: LIG brochure on request", () => {
  const lead = { ...PROJECTS.oneStreet, message_body: "LIG project brochure" };
  const out = polishWhatsAppLayout(buildMandatoryAssetReply(lead, ""), lead);
  assertValidUrl(out, ONE_STREET_BROCHURE);
  assert.match(out, /One Street|LIG/i);
  return { preview: out };
});

scenario("Virasat: site visit bundle includes map", () => {
  const lead = { ...PROJECTS.miracle, primary_project_name: "The Grand Virasat", message_body: "Site visit karna hai weekend" };
  const out = runPipeline(
    "Weekend mein site visit ho sakta hai.\n\n📍 The Grand Virasat\nAB Bypass, Balya Kheda (near Emerald Heights), Indore\n\nHamare specialist *Sunita* site par milenge.\n\n📞 +91 96443 25000",
    lead,
    "Customer: Interested in The Grand Virasat #grandvirasat\nVaani: Brochure sent",
    2,
  ).text;
  assert.match(out, /XaQGcu4ypmbJWABc7/);
  assert.match(out, /Sunita/);
  return { preview: out.slice(0, 160) };
});

// --- Dual brochure (Rishi case) ---
scenario("Miracle+One Street: dual brochure URLs", () => {
  const thread = [
    "Customer: View Commercial",
    "Vaani: Ya dono ke liye brochure chahiye?",
    "Customer: Haa brochure bhej do dono projects ka",
  ].join("\n");
  const lead = {
    name: "Rishi",
    message_body: "Haa brochure bhej do dono projects ka",
    primary_brochure_url: MIRACLE_BROCHURE,
  };
  const out = guards.buildMultiBrochureBundle(lead, thread);
  assert.equal(countDistinctBrochureUrls(out), 2);
  assertValidUrl(out, ONE_STREET_BROCHURE);
  assertValidUrl(out, MIRACLE_BROCHURE);
  return { preview: out.slice(0, 150) };
});

// --- Soft ack should NOT block explicit asks ---
scenario("Explicit ask after soft ack — still replies", () => {
  const thread = [
    "Customer: Investment",
    "Vaani: portfolio pitch",
    "Customer: Ok",
    "Customer: Brochure bhej do",
  ].join("\n");
  const lead = { ...PROJECTS.oracle, message_body: "Brochure bhej do" };
  assert.equal(guards.shouldSuppressOutboundReply(lead, thread), false);
  const out = buildMandatoryAssetReply(lead, thread);
  assert.ok(out.includes(ORACLE_BROCHURE));
  return { preview: out.slice(0, 100) };
});

// --- URL fix ---
scenario("Broken drive.google spacing fixed", () => {
  const broken = "Link: https://drive. google. com/file/d/1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM/view?usp=sharing";
  const fixed = fixBrokenUrls(broken);
  assert.doesNotMatch(fixed, /drive\.\s+google/);
  assertValidUrl(fixed, ORACLE_BROCHURE);
  return { preview: fixed };
});

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok).length;
console.log(`\n=== Summary: ${passed} passed, ${failed} failed ===`);

if (failed === 0) {
  console.log("\n--- Sample Oracle visit bundle (mobile preview) ---");
  const sample = runPipeline(
    "Weekend visit ke liye main slot fix kar deti hoon.",
    { ...PROJECTS.oracle, message_body: "Weekend visit" },
    "Customer: Oracle City\nVaani: Brochure sent\nCustomer: 1200 sq ft plot\nVaani: Budget?\nCustomer: 40 lacs",
    6,
  );
  console.log(sample.text);
}

process.exit(failed > 0 ? 1 : 0);
