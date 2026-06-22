/**
 * Riyasat, Maharaja, Broker — full pipeline regression (SP, video, map, rate, CRM mismatch).
 * Run: node scripts/test-vaani-new-projects.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const root = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const pm = require("./project-match.js");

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
    inferActiveProjectSlug, inferCustomerRequestedProjectSlug, stripMisalignedProjectMedia,
    swapWrongSalespersonPhonesInText, fixBrokenUrls, wantsPricingInquiry,
    applyCustomerRequestedProjectFromInbound,
    enforceNoPricePolicy,
    ASSET_VIDEOS, ASSET_BROCHURES, ASSET_MAPS, SSP_SALESPERSON_BY_SLUG,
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
  inferCustomerRequestedProjectSlug,
  stripMisalignedProjectMedia,
  swapWrongSalespersonPhonesInText,
  fixBrokenUrls,
  wantsPricingInquiry,
  applyCustomerRequestedProjectFromInbound,
  enforceNoPricePolicy,
  ASSET_VIDEOS,
  ASSET_BROCHURES,
  ASSET_MAPS,
  SSP_SALESPERSON_BY_SLUG,
} = fn();

const RIYASAT_BROCHURE = ASSET_BROCHURES["the-grand-riyasat"];
const MAHARAJA_BROCHURE = ASSET_BROCHURES["king-estate-maharaja"];
const RIYASAT_MAP = ASSET_MAPS["the-grand-riyasat"];
const MAHARAJA_MAP = ASSET_MAPS["king-estate-maharaja"];
const RIYASAT_VIDEO = ASSET_VIDEOS["the-grand-riyasat"];
const VIRASAT_VIDEO = ASSET_VIDEOS["the-grand-virasat"];
const MIRACLE_VIDEO = ASSET_VIDEOS["singapore-miracle"];

const RIYASAT_LEAD = {
  name: "Suresh",
  stage: "contacted",
  primary_source: "meta_lead_form",
  primary_project_name: "The Grand Riyasat",
  primary_brochure_url: RIYASAT_BROCHURE,
  primary_map_link: RIYASAT_MAP,
  primary_location_text: "Super Corridor, Indore",
  primary_video_url: RIYASAT_VIDEO,
  primary_salesperson_name: "Anil Sindhiya",
  primary_salesperson_phone: "919893412663",
};

const MAHARAJA_LEAD = {
  name: "Deepak",
  stage: "contacted",
  primary_source: "meta_lead_form",
  primary_project_name: "King Estate Maharaja",
  primary_brochure_url: MAHARAJA_BROCHURE,
  primary_map_link: MAHARAJA_MAP,
  primary_location_text: "Super Corridor, Indore",
  primary_salesperson_name: "Kamal Rathore",
  primary_salesperson_phone: "917471106617",
};

const BROKER_LEAD = {
  name: "Rajesh",
  stage: "contacted",
  form_kind: "brokers",
  primary_source: "meta_lead_form",
  primary_project_name: "Brokers Form",
  primary_salesperson_name: "Pooja Joshi",
  primary_salesperson_phone: "917471170193",
};

function runPipeline(raw, lead, threadNorm, threadMsgCount = 2) {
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
  return { text, visitBundleTurn, activeSlug, lead };
}

let passed = 0;
let failed = 0;

function test(label, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${label}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${label}`);
    console.log(`      ${e.message}`);
  }
}

console.log("=== Riyasat / Maharaja / Broker scenario tests ===\n");

test("Riyasat: brochure on meta form lead", () => {
  const lead = { ...RIYASAT_LEAD, message_body: "Brochure bhej do" };
  const out = buildMandatoryAssetReply(lead, "");
  assert.match(out, /Riyasat|brochure/i);
  assert.ok(out.includes(RIYASAT_BROCHURE));
});

test("Riyasat: video request → Riyasat URL not Virasat/Miracle", () => {
  const lead = {
    ...RIYASAT_LEAD,
    message_body: "Grand Riyasat ka video bhejiye",
    primary_video_url: VIRASAT_VIDEO,
    primary_salesperson_phone: "919644325000",
    primary_salesperson_name: "Sunita",
  };
  const { text, lead: enriched } = runPipeline("", lead, "");
  assert.ok(text.includes(RIYASAT_VIDEO), `expected Riyasat video in:\n${text}`);
  assert.ok(!text.includes(VIRASAT_VIDEO), "must not send Virasat video");
  assert.ok(!text.includes(MIRACLE_VIDEO), "must not send Miracle video");
  assert.equal(enriched.primary_salesperson_name, "Anil Sindhiya");
  assert.ok(String(enriched.primary_salesperson_phone).endsWith("12663"));
});

test("Riyasat: rate question → no price, no YouTube", () => {
  const lead = { ...RIYASAT_LEAD, message_body: "Riyasat plot rate kya hai?" };
  const wrong = `Rate ₹3500 per sq ft.\n🎥 ${RIYASAT_VIDEO}`;
  const { text } = runPipeline(wrong, lead, "");
  assert.ok(!/(youtu\.be|youtube\.com)/i.test(text));
  assert.ok(!/₹|\blakh\b|\bper\s*sq\s*ft\b/i.test(text));
  assert.match(text, /Anil|brochure|site visit|WhatsApp par share nahi/i);
});

test("Riyasat: site visit → Super Corridor map + Anil", () => {
  const lead = { ...RIYASAT_LEAD, message_body: "Site visit karna hai weekend" };
  const { text, visitBundleTurn } = runPipeline(
    "Perfect Suresh! Weekend visit ke liye slot fix kar deti hoon.",
    lead,
    "Customer: 1800 sq ft plot\nVaani: Riyasat Super Corridor par available hai",
    4,
  );
  assert.ok(visitBundleTurn, "visit bundle expected");
  assert.ok(text.includes(RIYASAT_MAP), `missing Riyasat map in:\n${text}`);
  assert.match(text, /Anil Sindhiya|Sindhiya/i);
  assert.match(text, /98934\s*12663|12663/);
  assert.doesNotMatch(text, /Virasat|Miracle|Navlakha/i);
});

test("Riyasat vs Virasat: customer says Riyasat, CRM says Virasat → Riyasat wins", () => {
  const lead = {
    name: "Asha",
    message_body: "Grand Riyasat brochure chahiye",
    primary_project_name: "The Grand Virasat",
    primary_brochure_url: ASSET_BROCHURES["the-grand-virasat"],
    primary_salesperson_name: "Sunita",
    primary_salesperson_phone: "919644325000",
  };
  const { text, lead: enriched } = runPipeline("", lead, "");
  assert.ok(text.includes(RIYASAT_BROCHURE) || enriched.primary_brochure_url === RIYASAT_BROCHURE);
  assert.equal(enriched.primary_salesperson_name, "Anil Sindhiya");
});

test("Maharaja: brochure + Kamal SP", () => {
  const lead = { ...MAHARAJA_LEAD, message_body: "Maharaja brochure bhejo" };
  const out = buildMandatoryAssetReply(lead, "");
  assert.ok(out.includes(MAHARAJA_BROCHURE));
  const { lead: enriched } = runPipeline(out, lead, "");
  assert.equal(enriched.primary_salesperson_name, "Kamal Rathore");
  assert.ok(String(enriched.primary_salesperson_phone).endsWith("06617"));
});

test("Maharaja: video request → no wrong YouTube attached", () => {
  const lead = {
    ...MAHARAJA_LEAD,
    message_body: "King Estate Maharaja ka video chahiye",
    primary_video_url: MIRACLE_VIDEO,
  };
  const { text } = runPipeline(`Yeh video dekho\n🎥 ${MIRACLE_VIDEO}`, lead, "");
  assert.ok(!/(youtu\.be|youtube\.com)/i.test(text), "no youtube when Maharaja has no catalog video");
});

test("Maharaja: rate question → no price disclosure", () => {
  assert.equal(wantsPricingInquiry("Maharaja plot rate kitna hai"), true);
  const lead = { ...MAHARAJA_LEAD, message_body: "Maharaja plot rate kitna hai" };
  const { text } = runPipeline("Plots 40 Lakh se start.", lead, "");
  assert.ok(!/₹|\blakh\b|\bcrore\b/i.test(text));
  assert.match(text, /Kamal|brochure|site visit/i);
});

test("Maharaja: site visit → Kamal + correct map", () => {
  const lead = { ...MAHARAJA_LEAD, message_body: "Site visit weekend" };
  const { text, visitBundleTurn } = runPipeline(
    "Weekend visit King Estate Maharaja par perfect hai.",
    lead,
    "Customer: 1000 sq ft plot chahiye",
    3,
  );
  assert.ok(visitBundleTurn);
  assert.ok(text.includes(MAHARAJA_MAP));
  assert.match(text, /Kamal Rathore/i);
  assert.match(text, /06617/);
});

test("Maharaja vs Riyasat: same corridor, different SP on rate ask", () => {
  const riyasatMsg = { ...RIYASAT_LEAD, message_body: "Riyasat rate?" };
  const maharajaMsg = { ...MAHARAJA_LEAD, message_body: "Maharaja rate?" };
  const r = runPipeline("", riyasatMsg, "");
  const m = runPipeline("", maharajaMsg, "");
  assert.equal(r.lead.primary_salesperson_name, "Anil Sindhiya");
  assert.equal(m.lead.primary_salesperson_name, "Kamal Rathore");
  assert.notEqual(r.lead.primary_salesperson_phone, m.lead.primary_salesperson_phone);
  assert.ok(!/(youtu\.be|youtube\.com)/i.test(r.text));
  assert.ok(!/(youtu\.be|youtube\.com)/i.test(m.text));
});

test("Broker: default Pooja SP on broker form lead", () => {
  const lead = { ...BROKER_LEAD, message_body: "Call karo" };
  const { lead: enriched } = runPipeline("", lead, "");
  assert.equal(enriched.primary_salesperson_name, "Pooja Joshi");
  assert.ok(String(enriched.primary_salesperson_phone).endsWith("70193"));
});

test("Broker: client wants Marina → Marina SP (Pooja)", () => {
  const lead = {
    ...BROKER_LEAD,
    message_body: "Client ko Marina 3 BHK chahiye, brochure bhejo",
  };
  const { lead: enriched } = runPipeline("", lead, "");
  assert.match(enriched.primary_project_name || "", /Marina/i);
  assert.equal(enriched.primary_salesperson_name, "Pooja Joshi");
});

test("Broker: client wants Riyasat → switches to Anil", () => {
  const lead = {
    ...BROKER_LEAD,
    message_body: "Mere client ko Grand Riyasat mein interest hai",
  };
  const { lead: enriched } = runPipeline("", lead, "");
  assert.match(enriched.primary_project_name || "", /Riyasat/i);
  assert.equal(enriched.primary_salesperson_name, "Anil Sindhiya");
  assert.ok(String(enriched.primary_salesperson_phone).endsWith("12663"));
});

test("Broker: Riyasat rate for client → no video", () => {
  const lead = {
    ...BROKER_LEAD,
    message_body: "Client puch raha hai Riyasat ka rate kya hai",
    primary_video_url: MIRACLE_VIDEO,
  };
  const { text } = runPipeline(`Video: ${MIRACLE_VIDEO}`, lead, "");
  assert.ok(!/(youtu\.be|youtube\.com)/i.test(text));
});

test("CRM mismatch: Maharaja lead with Marina SP in reply → Kamal", () => {
  const lead = {
    ...MAHARAJA_LEAD,
    primary_salesperson_name: "Pooja Joshi",
    primary_salesperson_phone: "917471170193",
    message_body: "Site visit",
  };
  const claude =
    "King Estate Maharaja Super Corridor par visit karenge. Pooja ka number +91 74711 70193.";
  const { text, lead: enriched } = runPipeline(claude, lead, "", 3);
  assert.match(text, /Kamal Rathore/i);
  assert.match(text, /06617/);
  assert.ok(!text.includes("70193") || text.includes("06617"));
  assert.equal(enriched.primary_salesperson_name, "Kamal Rathore");
});

test("project-match: Riyasat meta form not Marina is_primary", () => {
  const projects = [
    {
      name: "the-grand-riyasat",
      display_name: "The Grand Riyasat",
      salesperson_name: "Anil Sindhiya",
      salesperson_phone: "919893412663",
      is_primary: false,
    },
    {
      name: "singapore-marina",
      display_name: "Singapore Marina",
      salesperson_name: "Pooja Joshi",
      salesperson_phone: "917471170193",
      is_primary: true,
    },
  ];
  const lead = {
    primary_source: "meta_lead_form",
    primary_project_name: "The Grand Riyasat",
    form_id: "26991139973912878",
    message: "Meta Lead Form. Interested in The Grand Riyasat",
  };
  const matched = pm.matchProject(projects, lead);
  assert.equal(matched?.name, "the-grand-riyasat");
  assert.equal(matched?.salesperson_name, "Anil Sindhiya");
});

test("inferCustomerRequestedProjectSlug: Maharaja not Riyasat", () => {
  const slug = inferCustomerRequestedProjectSlug(
    "King Estate Maharaja 1800 sq ft plot",
    "",
    { primary_project_name: "The Grand Riyasat" },
  );
  assert.equal(slug, "king-estate-maharaja");
});

test("Catalog SP phones match Supabase for all 3 new projects", () => {
  assert.deepEqual(SSP_SALESPERSON_BY_SLUG["the-grand-riyasat"], {
    name: "Anil Sindhiya",
    phone: "919893412663",
  });
  assert.deepEqual(SSP_SALESPERSON_BY_SLUG["king-estate-maharaja"], {
    name: "Kamal Rathore",
    phone: "917471106617",
  });
  assert.deepEqual(SSP_SALESPERSON_BY_SLUG["brokers-form"], {
    name: "Pooja Joshi",
    phone: "917471170193",
  });
});

console.log(`\n=== Summary: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
