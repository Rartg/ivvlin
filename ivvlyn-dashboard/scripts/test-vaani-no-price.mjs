/**
 * SSP policy: never reveal price/rate/₹ in WhatsApp chat — warm redirect only.
 * Run: node scripts/test-vaani-no-price.mjs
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
    buildMandatoryAssetReply, buildNoPriceReply, enforceNoPricePolicy,
    enforceProjectMedia, stripPricingFromText, containsPriceDisclosure,
    wantsPricingInquiry, applyCustomerRequestedProjectFromInbound,
    alignLeadProjectWithReply, alignLeadSalespersonWithThread,
    applyProjectAssetsToLead, inferActiveProjectSlug, stripMisalignedProjectMedia,
    swapWrongSalespersonPhonesInText, polishWhatsAppLayout,
  };`,
);

const {
  buildMandatoryAssetReply,
  buildNoPriceReply,
  enforceNoPricePolicy,
  enforceProjectMedia,
  stripPricingFromText,
  containsPriceDisclosure,
  wantsPricingInquiry,
  applyCustomerRequestedProjectFromInbound,
  alignLeadProjectWithReply,
  alignLeadSalespersonWithThread,
  applyProjectAssetsToLead,
  inferActiveProjectSlug,
  stripMisalignedProjectMedia,
  swapWrongSalespersonPhonesInText,
  polishWhatsAppLayout,
} = fn();

const MIRACLE_VIDEO = "https://youtu.be/-6t81PuwAYw?si=d4PDHB8OQFEd_Qqc";

function assertNoPrice(text, label) {
  assert.ok(!containsPriceDisclosure(text), `${label}: must not disclose price:\n${text}`);
}

function runPipeline(raw, lead, threadNorm = "") {
  let text = String(raw || "").trim();
  lead = applyCustomerRequestedProjectFromInbound(lead, threadNorm);
  lead = alignLeadProjectWithReply(lead, text, threadNorm);
  lead = alignLeadSalespersonWithThread(lead, text, threadNorm);
  text = swapWrongSalespersonPhonesInText(text, lead);
  const activeSlug = inferActiveProjectSlug(text, threadNorm, lead);
  text = stripMisalignedProjectMedia(text, lead, activeSlug);
  lead = activeSlug ? applyProjectAssetsToLead(lead, activeSlug) : lead;
  text = enforceProjectMedia(text, lead, threadNorm);
  text = enforceNoPricePolicy(text, lead, threadNorm);
  if (!String(text || "").trim()) {
    text = buildMandatoryAssetReply(lead, threadNorm) || "";
    text = enforceNoPricePolicy(text, lead, threadNorm);
  }
  return { text: polishWhatsAppLayout(text, lead), lead };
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

console.log("=== No-price policy tests ===\n");

test("wantsPricingInquiry detects common price asks", () => {
  assert.equal(wantsPricingInquiry("Miracle ka rate kya hai?"), true);
  assert.equal(wantsPricingInquiry("Price 4 1000 sq ft"), true);
  assert.equal(wantsPricingInquiry("kitne mein milega"), true);
  assert.equal(wantsPricingInquiry("Marina ka video bhejo"), false);
});

test("containsPriceDisclosure catches ₹ and lakh", () => {
  assert.equal(containsPriceDisclosure("Flats from ₹45 Lakh onwards"), true);
  assert.equal(containsPriceDisclosure("Rate is 8500 per sq ft"), true);
  assert.equal(containsPriceDisclosure("Site visit karenge?"), false);
});

test("stripPricingFromText removes price lines", () => {
  const out = stripPricingFromText(
    "Great choice!\nFlats from ₹55 Lakh se upar.\nSite visit karenge?",
  );
  assertNoPrice(out, "strip");
  assert.match(out, /site visit/i);
});

test("buildNoPriceReply is warm and redirects to specialist", () => {
  const lead = {
    name: "Rahul",
    primary_project_name: "Singapore Miracle",
    primary_salesperson_name: "Nayan Vagrecha",
    primary_salesperson_phone: "917471185956",
    message_body: "Rate kya hai?",
  };
  const reply = buildNoPriceReply(lead, "");
  assertNoPrice(reply, "no-price reply");
  assert.match(reply, /Nayan Vagrecha/i);
  assert.match(reply, /85956/);
  assert.match(reply, /brochure|site visit/i);
  assert.match(reply, /WhatsApp par share nahi/i);
});

test("buildMandatoryAssetReply for rate → no price", () => {
  const lead = {
    name: "Priya",
    message_body: "Oracle city property rate?",
    primary_project_name: "Singapore Oracle City",
    price_range_display: "₹2500 per sq ft onwards",
  };
  const reply = buildMandatoryAssetReply(lead, "");
  assertNoPrice(reply, "mandatory rate");
  assert.match(reply, /Oracle/i);
});

test("Claude dual-brochure on Pricing details → no-price redirect", () => {
  const lead = {
    name: "Adv Kanhaiya Agrawal",
    message_body: "Pricing details",
    primary_project_name: "Singapore Miracle",
    primary_salesperson_name: "Nayan Vagrecha",
    primary_salesperson_phone: "917471185956",
  };
  const bad =
    "Bilkul Adv! 😊 Dono projects ke brochure:\n\nSingapore One Street (LIG Square):\nhttps://drive.google.com/file/d/1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW/view?usp=sharing\n\nSingapore Miracle (Navlakha):\nhttps://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing";
  const out = enforceNoPricePolicy(bad, lead, "");
  assertNoPrice(out, "pricing details");
  assert.doesNotMatch(out, /Dono projects/i);
  assert.match(out, /Nayan/i);
});

test("Claude leaked ₹45 Lakh → stripped and replaced", () => {
  const lead = {
    name: "Amit",
    message_body: "Marina flat rate?",
    primary_project_name: "Singapore Marina",
    primary_salesperson_name: "Pooja Joshi",
    primary_salesperson_phone: "917471170193",
  };
  const bad =
    "Marina mein 3 BHK flats ~₹85 Lakh se start hote hain. Weekend visit karenge?";
  const { text } = runPipeline(bad, lead, "");
  assertNoPrice(text, "claude leak");
  assert.match(text, /Pooja|brochure|site visit|specialist/i);
});

test("Claude indicative rate line → full no-price redirect", () => {
  const lead = {
    name: "Vivek",
    message_body: "Miracle shop rate?",
    primary_project_name: "Singapore Miracle",
    primary_salesperson_name: "Nayan Vagrecha",
    primary_salesperson_phone: "917471185956",
  };
  const bad = "Indicative rate Navlakha shops ke liye size par depend karta hai — ₹45 Lakh band.";
  const { text } = runPipeline(bad, lead, "");
  assertNoPrice(text, "indicative");
});

test("Rate ask strips video and never sends YouTube", () => {
  const lead = {
    name: "Sneha",
    message_body: "Riyasat plot kitne ka hai?",
    primary_project_name: "The Grand Riyasat",
    primary_video_url: MIRACLE_VIDEO,
    primary_salesperson_name: "Anil Sindhiya",
    primary_salesperson_phone: "919893412663",
  };
  const { text } = runPipeline(`Video: ${MIRACLE_VIDEO}`, lead, "");
  assertNoPrice(text, "riyasat rate");
  assert.ok(!/(youtu\.be|youtube\.com)/i.test(text));
  assert.match(text, /Anil|Sindhiya/i);
});

test("Maharaja rate — Kamal SP, no numbers", () => {
  const lead = {
    name: "Deepak",
    message_body: "Maharaja plot rate kitna hai",
    primary_project_name: "King Estate Maharaja",
    primary_salesperson_name: "Kamal Rathore",
    primary_salesperson_phone: "917471106617",
    price_range_display: "1800 sqft @ 4500/sqft",
  };
  const { text } = runPipeline("", lead, "");
  assertNoPrice(text, "maharaja");
  assert.match(text, /Kamal/i);
});

test("Broker client rate ask — no price", () => {
  const lead = {
    name: "Rajesh",
    form_kind: "brokers",
    message_body: "Client puch raha hai Marina ka rate",
    primary_project_name: "Brokers Form",
    primary_salesperson_name: "Pooja Joshi",
    primary_salesperson_phone: "917471170193",
  };
  const { text } = runPipeline("Marina 3BHK ₹85 Lakh se available hai.", lead, "");
  assertNoPrice(text, "broker rate");
});

test("Virasat rate with CRM price_range_display leaked", () => {
  const lead = {
    name: "Customer",
    message_body: "Virasat plot price?",
    primary_project_name: "The Grand Virasat",
    price_range_display: "Plots from 40 Lakh",
    primary_salesperson_name: "Sunita",
    primary_salesperson_phone: "919644325000",
  };
  const { text } = runPipeline("", lead, "");
  assertNoPrice(text, "virasat");
  assert.match(text, /Sunita/i);
});

test("Oracle per sq ft ask — no sqft rate", () => {
  const lead = {
    name: "Rahul",
    message_body: "Oracle city price per sq ft?",
    primary_project_name: "Singapore Oracle City",
    primary_salesperson_name: "Nandan Kumar",
    primary_salesperson_phone: "917471173293",
  };
  const bad = "Rau Bypass par rate lagbhag 3500 per sq ft hai.";
  const { text } = runPipeline(bad, lead, "");
  assertNoPrice(text, "sqft");
});

test("Budget question from customer is NOT a price disclosure in reply", () => {
  const lead = {
    name: "Test",
    message_body: "Budget 80 lakh hai",
    primary_project_name: "The Grand Virasat",
  };
  const claude = "80 lakh budget ke liye Virasat bahut acha fit hai. Site visit karenge?";
  const { text } = runPipeline(claude, lead, "");
  assertNoPrice(text, "budget ack");
  assert.match(text, /visit|Virasat/i);
});

test("Non-price brochure request still sends brochure URL", () => {
  const brochure =
    "https://drive.google.com/file/d/1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM/view?usp=sharing";
  const lead = {
    name: "Rahul",
    message_body: "Brochure bhej do",
    primary_project_name: "Singapore Oracle City",
    primary_brochure_url: brochure,
  };
  const { text } = runPipeline("", lead, "");
  assert.ok(text.includes(brochure), "brochure URL must be sent");
  assertNoPrice(text, "brochure");
});

test("Empty Claude on rate → mandatory no-price", () => {
  const lead = {
    name: "Neha",
    message_body: "One Street showroom rate?",
    primary_project_name: "Singapore One Street",
    primary_salesperson_name: "Priyanka",
    primary_salesperson_phone: "917471144333",
  };
  const { text } = runPipeline("", lead, "");
  assertNoPrice(text, "empty claude rate");
  assert.match(text, /Priyanka|brochure|site visit/i);
});

test("Multi-turn: price after brochure still no price", () => {
  const thread =
    "Customer: Brochure bhej do\nVaani: Yeh lo brochure link\nCustomer: Ab rate batao";
  const lead = {
    name: "Kiran",
    message_body: "Ab rate batao",
    primary_project_name: "Singapore Marina",
    primary_salesperson_name: "Pooja Joshi",
    primary_salesperson_phone: "917471170193",
  };
  const { text } = runPipeline("Marina flats ka rate ₹85 Lakh se hai.", lead, thread);
  assertNoPrice(text, "multi-turn rate");
});

console.log(`\n=== Summary: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
