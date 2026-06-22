/**
 * Broker SSG branding, video project alignment, pricing vs video guards.
 * Run: node scripts/test-vaani-broker-media.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(root, "parse-enhanced-reply-minimal.js"), "utf8");
const part1 = src.split("let response = $input.first().json")[0];
const fnStart = src.indexOf("function formatSpPhone");
const fnEnd = src.indexOf("text = stripLeadingPlannerMonologue");
const fn = new Function(
  `${part1}${src.slice(fnStart, fnEnd)}; return {
    enforceProjectMedia, buildMandatoryAssetReply, applyProjectAssetsToLead,
    inferCustomerRequestedProjectSlug, wantsPricingInquiry, stripYouTubeUrls,
    applyCustomerRequestedProjectFromInbound,
    enforceNoPricePolicy,
    ASSET_VIDEOS, SSP_SALESPERSON_BY_SLUG,
  };`,
);

const {
  enforceProjectMedia,
  buildMandatoryAssetReply,
  applyProjectAssetsToLead,
  inferCustomerRequestedProjectSlug,
  wantsPricingInquiry,
  stripYouTubeUrls,
  applyCustomerRequestedProjectFromInbound,
  enforceNoPricePolicy,
  ASSET_VIDEOS,
  SSP_SALESPERSON_BY_SLUG,
} = fn();

const MARINA_VIDEO = ASSET_VIDEOS["singapore-marina"];
const MIRACLE_VIDEO = ASSET_VIDEOS["singapore-miracle"];
const VIRASAT_VIDEO = ASSET_VIDEOS["the-grand-virasat"];
const RIYASAT_VIDEO = ASSET_VIDEOS["the-grand-riyasat"];

function runMediaPipeline(raw, lead, threadNorm) {
  const inbound = lead.message_body || lead.message || "";
  lead = applyCustomerRequestedProjectFromInbound(lead, threadNorm);
  const slug = inferCustomerRequestedProjectSlug(inbound, threadNorm, lead);
  let enriched = slug ? applyProjectAssetsToLead(lead, slug) : lead;
  let text = enforceProjectMedia(String(raw || "").trim(), enriched, threadNorm);
  if (!String(text || "").trim() && wantsPricingInquiry(inbound)) {
    text = buildMandatoryAssetReply(enriched, threadNorm) || "";
    text = enforceNoPricePolicy(text, enriched, threadNorm);
  }
  if (!String(text || "").trim() && /\b(video|vedio)\b/i.test(inbound)) {
    text = enforceProjectMedia("", enriched, threadNorm);
  }
  return { text, slug, lead: enriched };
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

console.log("=== Broker / media / pricing tests ===\n");

test("wantsPricingInquiry detects rate but not video", () => {
  assert.equal(wantsPricingInquiry("What is the rate of Marina flats?"), true);
  assert.equal(wantsPricingInquiry("Marina ka video bhejo"), false);
  assert.equal(wantsPricingInquiry("property rates kitna hai"), true);
});

test("Marina video request → Marina URL not Miracle", () => {
  const lead = {
    name: "Rahul",
    message_body: "Marina project ka video bhejiye",
    primary_project_name: "Singapore Miracle",
    primary_video_url: MIRACLE_VIDEO,
  };
  const { text } = runMediaPipeline("Sure, yeh video dekho", lead, "");
  assert.ok(text.includes(MARINA_VIDEO), `expected Marina video, got:\n${text}`);
  assert.ok(!text.includes(MIRACLE_VIDEO), "must not include Miracle video");
});

test("Virasat video request → Virasat URL when CRM says Miracle", () => {
  const lead = {
    name: "Priya",
    message_body: "Grand Virasat ka vedio chahiye",
    primary_project_name: "Singapore Miracle",
    primary_video_url: MIRACLE_VIDEO,
  };
  const { text } = runMediaPipeline("", lead, "");
  assert.ok(text.includes(VIRASAT_VIDEO), `expected Virasat video, got:\n${text}`);
  assert.ok(!text.includes(MIRACLE_VIDEO));
});

test("Rate question strips video and returns no-price redirect", () => {
  const lead = {
    name: "Amit",
    message_body: "Miracle ka rate kya hai?",
    primary_project_name: "Singapore Miracle",
    primary_video_url: MIRACLE_VIDEO,
    primary_salesperson_name: "Nayan Vagrecha",
    primary_salesperson_phone: "917471185956",
  };
  const wrongReply = `Rates batati hoon.\n\n🎥 ${MIRACLE_VIDEO}`;
  const { text } = runMediaPipeline(wrongReply, lead, "");
  assert.ok(!/(youtu\.be|youtube\.com)/i.test(text), "video must be stripped on rate ask");
  assert.ok(!/₹|\blakh\b|\bindicative\s+rate/i.test(text), "must not disclose price");
  assert.match(text, /brochure|site visit|specialist|WhatsApp par share nahi/i);
});

test("buildMandatoryAssetReply for rate when Claude empty", () => {
  const lead = {
    name: "Sneha",
    message_body: "Oracle city property rate?",
    primary_project_name: "Singapore Oracle City",
    primary_salesperson_name: "Nandan Kumar",
    primary_salesperson_phone: "917471173293",
  };
  const reply = enforceNoPricePolicy(buildMandatoryAssetReply(lead, ""), lead, "");
  assert.ok(!/₹|\blakh\b/i.test(reply));
  assert.match(reply, /Oracle|specialist|brochure|site visit/i);
});

test("stripYouTubeUrls removes all youtube links", () => {
  const out = stripYouTubeUrls(`Hi\n🎥 ${MARINA_VIDEO}\nThanks`);
  assert.ok(!out.includes("youtu.be"));
});

test("Riyasat video request → Riyasat URL + Anil SP", () => {
  const lead = {
    name: "Broker",
    message_body: "Riyasat project ka video bhejiye",
    primary_project_name: "Brokers Form",
    primary_video_url: MIRACLE_VIDEO,
    primary_salesperson_phone: "917471170193",
  };
  const { text, lead: enriched } = runMediaPipeline("", lead, "");
  assert.ok(text.includes(RIYASAT_VIDEO), `expected Riyasat video, got:\n${text}`);
  assert.ok(!text.includes(MIRACLE_VIDEO), "must not include Miracle video");
  assert.equal(enriched.primary_salesperson_name, "Anil Sindhiya");
  assert.ok(String(enriched.primary_salesperson_phone).endsWith("12663"));
});

test("Maharaja video request → no wrong YouTube when no catalog video", () => {
  const lead = {
    name: "Raj",
    message_body: "Maharaja ka video chahiye",
    primary_project_name: "Singapore Miracle",
    primary_video_url: MIRACLE_VIDEO,
  };
  const { text } = runMediaPipeline(`Yeh video dekho\n🎥 ${MIRACLE_VIDEO}`, lead, "");
  assert.ok(!text.includes(MIRACLE_VIDEO), "must not attach Miracle video for Maharaja");
  assert.ok(!/(youtu\.be|youtube\.com)/i.test(text), "no youtube when Maharaja has no video");
});

test("Broker lead keeps Pooja SP; Riyasat mention switches to Anil", () => {
  const lead = {
    name: "Broker",
    message_body: "Client ko Grand Riyasat mein interest hai, brochure bhejo",
    form_kind: "brokers",
    primary_project_name: "Brokers Form",
    primary_salesperson_name: "Pooja Joshi",
    primary_salesperson_phone: "917471170193",
  };
  const { lead: enriched } = runMediaPipeline("", lead, "");
  assert.equal(enriched.primary_salesperson_name, "Anil Sindhiya");
  assert.ok(String(enriched.primary_salesperson_phone).endsWith("12663"));
});

test("Catalog has dedicated SP for all 3 new projects", () => {
  assert.equal(SSP_SALESPERSON_BY_SLUG["the-grand-riyasat"].name, "Anil Sindhiya");
  assert.equal(SSP_SALESPERSON_BY_SLUG["king-estate-maharaja"].name, "Kamal Rathore");
  assert.equal(SSP_SALESPERSON_BY_SLUG["brokers-form"].name, "Pooja Joshi");
  assert.ok(ASSET_VIDEOS["the-grand-riyasat"]);
  assert.equal(ASSET_VIDEOS["king-estate-maharaja"], undefined);
});

console.log(`\n=== Summary: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
