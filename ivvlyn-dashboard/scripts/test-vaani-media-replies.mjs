/**
 * Regression: price → no-price (not brochure), map/video for Luxuria & buttons.
 * Run: node scripts/test-vaani-media-replies.mjs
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
    buildNoPriceReply, buildMandatoryAssetReply, buildLocationMapReply,
    buildVideoOrMapFallbackReply, enforceNoPricePolicy, enforceProjectMedia,
    enforceProjectLocation, wantsPricingInquiry, wantsLocation,
    applyCustomerRequestedProjectFromInbound, applyProjectAssetsToLead,
    inferProjectSlugFromHayFull, stripDuplicateBlocks, polishWhatsAppLayout,
    repairGluedDriveUrls, buildBrochureResendReply, threadContainsBrochureUrl,
    fixBrokenUrls, trimToMaxWords, rejoinSplitDriveUrls, canonicalizeDriveBrochureUrls,
    parseInboundDisplay, wantsMultipleBrochures, ensureMapLinkPresent,
    textPromisesLocationWithoutMap,
    wantsSalespersonContact, buildSalespersonContactReply, enforceSalespersonContactRequest,
    wantsCallingTime, buildCallingTimeReply, buildBrokerCatalogPickReply,
    resolveBrokerCatalogPick, isBrokerLead,
    inferCustomerRequestedProjectSlug, fixVaaniHindiFeminine,
    stripLeakedReplacementPlaceholders,
  };`,
);

const {
  buildNoPriceReply,
  buildMandatoryAssetReply,
  buildLocationMapReply,
  buildVideoOrMapFallbackReply,
  enforceNoPricePolicy,
  enforceProjectMedia,
  enforceProjectLocation,
  wantsPricingInquiry,
  wantsLocation,
  applyCustomerRequestedProjectFromInbound,
  applyProjectAssetsToLead,
  inferProjectSlugFromHayFull,
  stripDuplicateBlocks,
  polishWhatsAppLayout,
  parseInboundDisplay,
  wantsMultipleBrochures,
  ensureMapLinkPresent,
  textPromisesLocationWithoutMap,
  wantsSalespersonContact,
  buildSalespersonContactReply,
  enforceSalespersonContactRequest,
  wantsCallingTime,
  buildCallingTimeReply,
  buildBrokerCatalogPickReply,
  resolveBrokerCatalogPick,
  isBrokerLead,
  inferCustomerRequestedProjectSlug,
  fixVaaniHindiFeminine,
  stripLeakedReplacementPlaceholders,
  repairGluedDriveUrls,
  buildBrochureResendReply,
  threadContainsBrochureUrl,
  fixBrokenUrls,
  trimToMaxWords,
  rejoinSplitDriveUrls,
  canonicalizeDriveBrochureUrls,
} = fn();

const MIRACLE_BROCHURE =
  "https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing";
const ONE_STREET_BROCHURE =
  "https://drive.google.com/file/d/1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW/view?usp=sharing";
const VIRASAT_BROCHURE =
  "https://drive.google.com/file/d/121pY5WL62w4yphKQXbSDdYYi6Aib1m-U/view?usp=sharing";

const LUXURIA_MAP = "https://maps.app.goo.gl/hXJTLmqDvYa5aTEG9";
const CLAUDE_BROCHURE_DUMP =
  "Bilkul Adv! 😊 Dono projects ke brochure:\n\nSingapore One Street (LIG Square):\nhttps://drive.google.com/file/d/1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW/view?usp=sharing\n\nSingapore Miracle (Navlakha):\nhttps://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing";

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

console.log("=== Media & price reply tests ===\n");

test("Pricing details → no-price, not dual brochure", () => {
  const lead = {
    name: "Adv Kanhaiya Agrawal",
    primary_project_name: "Singapore Miracle",
    primary_salesperson_name: "Nayan Vagrecha",
    primary_salesperson_phone: "917471185956",
    message_body: "Pricing details",
  };
  const out = enforceNoPricePolicy(CLAUDE_BROCHURE_DUMP, lead, "");
  assert.match(out, /rates hum WhatsApp par share nahi/i);
  assert.doesNotMatch(out, /Dono projects ke brochure/i);
  assert.doesNotMatch(out, /drive\.google\.com/i);
});

test("Rate? → no-price, not brochure", () => {
  const lead = {
    name: "ANUSHRI",
    primary_project_name: "Singapore Miracle",
    message_body: "Rate?",
  };
  const out = enforceNoPricePolicy(CLAUDE_BROCHURE_DUMP, lead, "");
  assert.match(out, /brochure|site visit/i);
  assert.doesNotMatch(out, /Dono projects/i);
});

test("wantsMultipleBrochures false on price ask", () => {
  assert.equal(wantsMultipleBrochures("Pricing details", "Customer: Pricing details"), false);
  assert.equal(wantsMultipleBrochures("Rate?", ""), false);
});

test("British Grand resolves to luxuria slug", () => {
  assert.equal(inferProjectSlugFromHayFull("Map of British Grand"), "luxuria");
  assert.equal(inferProjectSlugFromHayFull("British Grand"), "luxuria");
});

test("Loc button title triggers wantsLocation", () => {
  assert.equal(wantsLocation("Loc of British Grand"), true);
  assert.equal(wantsLocation(parseInboundDisplay('{"type":"button_reply","button_reply":{"title":"Loc of British Grand"}}')), true);
});

test("Map of British Grand → Luxuria map (not Miracle brochure)", () => {
  const lead = {
    name: "Test",
    primary_project_name: "Luxuria",
    property_interest: "Luxuria",
    message_body: '{"type":"button_reply","button_reply":{"title":"Map of British Grand"}}',
  };
  const out = enforceProjectLocation(CLAUDE_BROCHURE_DUMP, lead);
  assert.match(out, /Luxuria/i);
  assert.match(out, new RegExp(LUXURIA_MAP.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(out, /Miracle \(Navlakha\)/i);
});

test("Location ask keeps full maps.app.goo.gl URL after dedupe", () => {
  const withMap =
    "Singapore Luxuria, Gari Pipalya mein located hai.\n\n🗺️ Google Maps:\n" + LUXURIA_MAP;
  const out = stripDuplicateBlocks(withMap, "", { preserveVisitBundle: false });
  assert.match(out, /maps\.app\.goo\.gl\/hXJTLmqDvYa5aTEG9/);
  assert.doesNotMatch(out, /https:\/\/maps\.\s*$/m);
});

test("Luxuria video ask → map fallback (no fake video link text)", () => {
  const lead = applyProjectAssetsToLead(
    { name: "Test", primary_project_name: "Luxuria", message_body: "Laxuriya ki video" },
    "luxuria",
  );
  const claude =
    "Bilkul! 😊 Yeh lo Singapore Luxuria ki video link — Gari Pipalya mein affordable plots.";
  const out = enforceProjectMedia(claude, lead, "");
  assert.doesNotMatch(out, /video link/i);
  assert.match(out, /maps\.app\.goo\.gl|Google Maps/i);
});

test("wantsMultipleBrochures ignores assistant Dono in thread when customer asks map", () => {
  const thread =
    "Customer: Luxuria ka map bhej do\nVaani: Dono projects ke brochure:\nhttps://drive.google.com/file/d/1Gz88lHK";
  assert.equal(wantsMultipleBrochures("Luxuria ka map aur location bhej do", thread), false);
});

test("Oracle Rau map ask — Claude location text without URL gets map link", () => {
  const lead = {
    name: "Mahendra Barore",
    primary_project_name: "Singapore Oracle City",
    message_body: "Rau ka map aur site dewas road",
  };
  const claude =
    "Mahendra, yeh lo exact location — Rau Bypass, Dewas road side:\n\nSite pe direct jaana chahte ho?\nYa main arrange kar dun?";
  const slug = "oracle-city";
  const enriched = applyProjectAssetsToLead(lead, slug);
  const out = ensureMapLinkPresent(claude, enriched);
  assert.match(out, /1t9YakrLZu9JdJKL7/);
  assert.match(out, /Google Maps/i);
});

test("Recent batch location ask appends map even when current event is rate", () => {
  const lead = {
    name: "Vinita jain",
    primary_project_name: "Singapore Miracle",
    property_interest: "Singapore Miracle",
    primary_salesperson_name: "Nayan Vagrecha",
    primary_salesperson_phone: "917471185956",
    message_body: "Rate Kya hai",
  };
  const thread =
    "Customer: Rate Kya hai\n" +
    "Customer: Location";
  const noPrice = buildNoPriceReply(lead, thread);
  const out = ensureMapLinkPresent(noPrice, lead, thread);
  assert.match(out, /maps\.app\.goo\.gl\/3eH1ySeSxVbbxaVp6/);
  assert.match(out, /Navlakha Square, Indore/i);
});

test("buildLocationMapReply includes map for luxuria", () => {
  const lead = { name: "Test", primary_project_name: "Luxuria" };
  const out = buildLocationMapReply(lead, "luxuria");
  assert.ok(out.includes(LUXURIA_MAP), "map url present");
  assert.match(out, /Gari Pipalya/i);
});

const RIYASAT_BROCHURE =
  "https://drive.google.com/file/d/10V0nb7mi9mnvGTpxEMPl3rkB1d-NQzUI/view";

test("repairGluedDriveUrls splits viewIsme glue", () => {
  const glued = `Yeh lo!\n${RIYASAT_BROCHURE}Isme saari details hain.`;
  const out = repairGluedDriveUrls(glued);
  assert.ok(out.includes(`${RIYASAT_BROCHURE}\n\nIsme`), `expected split URL:\n${out}`);
  assert.ok(!out.includes("viewIsme"), "must not contain glued viewIsme");
});

test("repairGluedDriveUrls does not split ?usp=sharing query", () => {
  const intact = `Brochure:\n${MIRACLE_BROCHURE}\n\nIsme details hain.`;
  const out = repairGluedDriveUrls(intact);
  assert.equal(out, intact, `URL must stay intact:\n${out}`);
});

test("repairGluedDriveUrls splits sharingIsme glue", () => {
  const glued = `Brochure:\n${MIRACLE_BROCHURE}Isme details hain.`;
  const out = repairGluedDriveUrls(glued);
  assert.ok(out.includes(`${MIRACLE_BROCHURE}\n\nIsme`), `expected split after sharing:\n${out}`);
});

test("fixBrokenUrls repairs model-split sharing letters (Miracle lead)", () => {
  const broken = `Yeh lo brochure, anusriwas@gmail.com! 😊
https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=shari
n
g

Isme Singapore Miracle ke saare details hain — layout, amenities, aur location info.
Koi sawaal ho toh batayein!`;
  const out = polishWhatsAppLayout(fixBrokenUrls(broken), { name: "Anusri" });
  assert.ok(out.includes(MIRACLE_BROCHURE), `full URL missing:\n${out}`);
  assert.doesNotMatch(out, /^\s*[a-z]\s*$/m, `orphan letter lines:\n${out}`);
});

test("fixBrokenUrls repairs model-split sharing letters (Virasat lead)", () => {
  const broken = `Perfect! Plot sizes are 4,000, 8,000, and *12000 sq ft*. Here's the brochure:
https://drive.google.com/file/d/121pY5WL62w4yphKQXbSDdYYi6Aib1m-U/view?usp=sh
a
r
i
n
g
Aap kaunsa plot size aur budget mein soch rahe hain?`;
  const out = polishWhatsAppLayout(fixBrokenUrls(broken), { name: "Lead" });
  assert.ok(out.includes(VIRASAT_BROCHURE), `full URL missing:\n${out}`);
  assert.doesNotMatch(out, /^\s*[a-z]\s*$/m, `orphan letter lines:\n${out}`);
});

test("stripDuplicateBlocks + fixBrokenUrls keeps full drive URL", () => {
  const broken = `Yeh lo brochure! 😊
https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=shari
n
g
Isme details hain.`;
  const out = fixBrokenUrls(stripDuplicateBlocks(broken, ""));
  assert.ok(out.includes(MIRACLE_BROCHURE), `URL broken after dedupe:\n${out}`);
});

test("trimToMaxWords preserves drive URL without swallowing prose", () => {
  const long =
    `Ruchita, brochure already bhej diya tha! ${RIYASAT_BROCHURE}\n\nIsme The Grand Riyasat ke saare details hain. ` +
    "Aap next weekend ke liye confirm karwa du, ya pehle questions ho? Anil Sindhiya aapko receive karenge.";
  const out = trimToMaxWords(long, 45);
  assert.ok(out.includes("10V0nb7mi9mnvGTpxEMPl3rkB1d-NQzUI"), `URL lost:\n${out}`);
  assert.ok(!out.includes("viewIsme"), `URL glued:\n${out}`);
});

test("buildBrochureResendReply uses clean Riyasat link on own line", () => {
  const lead = {
    name: "Ruchita Nagar",
    primary_project_name: "The Grand Riyasat",
    primary_brochure_url: RIYASAT_BROCHURE,
    message_body: "Brochure",
  };
  const out = buildBrochureResendReply(applyProjectAssetsToLead(lead, "the-grand-riyasat"), "the-grand-riyasat");
  assert.ok(out.includes(RIYASAT_BROCHURE));
  assert.match(out, /Yeh lo brochure,\s*Ruchita/i);
  assert.ok(!out.includes("viewIsme"));
});

test("repeat explicit brochure ask resends same PDF link", () => {
  const lead = applyProjectAssetsToLead(
    {
      name: "Amit",
      primary_project_name: "Singapore One Street",
      message_body: "Brochure bhej do",
    },
    "singapore-one-street",
  );
  const thread = `Vaani: Yeh lo brochure\n${ONE_STREET_BROCHURE}`;
  const out = enforceProjectMedia("Bilkul, main brochure share kar rahi hoon.", lead, thread);
  assert.ok(out.includes(ONE_STREET_BROCHURE), `should resend brochure:\n${out}`);
  assert.doesNotMatch(out, /pehle hi bhej diya tha|upar wale messages/i);
});

test("brochure ask uses One Street from thread, not Miracle CRM default", () => {
  const thread =
    "Customer: Singapore One Street ka brochure chahiye\nVaani: Bilkul!\nCustomer: Brochure";
  const lead = applyCustomerRequestedProjectFromInbound(
    {
      name: "Lead",
      primary_project_name: "Singapore Miracle",
      primary_brochure_url: MIRACLE_BROCHURE,
      message_body: "Brochure",
    },
    thread,
  );
  const out = buildMandatoryAssetReply(lead, thread);
  assert.ok(out.includes(ONE_STREET_BROCHURE), `expected One Street brochure:\n${out}`);
  assert.ok(!out.includes(MIRACLE_BROCHURE), `must not default to Miracle:\n${out}`);
});

test("fixVaaniHindiFeminine corrects samjha to samjhi", () => {
  assert.equal(fixVaaniHindiFeminine("Theek hai, samjha — main brochure bhejti hoon."), "Theek hai, samjhi — main brochure bhejti hoon.");
  assert.match(fixVaaniHindiFeminine("Main samjha, aap One Street dekh rahe hain."), /main samjhi/i);
});

test("explicit brochure ask appends brochure when draft forgot link", () => {
  const lead = applyProjectAssetsToLead(
    {
      name: "Ruchita Nagar",
      primary_project_name: "The Grand Riyasat",
      message_body: "Brochure bhej do",
    },
    "the-grand-riyasat",
  );
  const out = enforceProjectMedia("Bilkul, main brochure share kar rahi hoon.", lead, "");
  assert.ok(out.includes(RIYASAT_BROCHURE), `brochure URL missing:\n${out}`);
});

test("first-touch Miracle interest replaces brochure promise with catalog brochure", () => {
  const lead = {
    name: "Harshit Divekar",
    primary_project_name: "Miracle",
    property_interest: "Miracle",
    primary_brochure_url: "",
    message_body: "Hii interested in miracle",
  };
  const draft =
    "Hi Harshit!\n\nSingapore Miracle hamare flagship mixed-use project hai Navlakha mein.\n\nBrochure abhi aapke liye ready kar rahi hoon — do sec mein share kar dungi.\n\nAap residential flat dekh rahe hain ya commercial space interested hain?";
  const out = enforceProjectMedia(draft, lead, "");
  assert.ok(out.includes(MIRACLE_BROCHURE), `Miracle brochure URL missing:\n${out}`);
  assert.doesNotMatch(out, /ready kar rahi|do sec|share kar dungi/i);
  assert.match(out, /Yeh lo Singapore Miracle ka brochure/i);
});

test("prior price ask does not override latest brochure request", () => {
  const lead = applyProjectAssetsToLead(
    {
      name: "Ashu Namdeo",
      primary_project_name: "Riyasat Mahal",
      primary_salesperson_name: "Anil Sindhiya",
      primary_salesperson_phone: "919893412663",
      message_body: "Brochure send kar do",
    },
    "the-grand-riyasat",
  );
  const thread = [
    "Customer: Rate Kya hai",
    "Vaani: Riyasat Mahal ke exact rates hum WhatsApp par share nahi karte.",
    "Customer: Brochure send kar do",
  ].join("\n");
  const out = enforceProjectMedia(
    "Yeh lo brochure! https://drive.google.com/file/d/10V0nb7mi9mnvGTpxEMPl3rkB1d-NQzUI/view",
    lead,
    thread,
  );
  assert.ok(out.includes(RIYASAT_BROCHURE), `brochure URL missing:\n${out}`);
  assert.doesNotMatch(out, /exact rates hum WhatsApp par share nahi/i);
});

test("repeat explicit brochure ask still resends brochure link", () => {
  const lead = applyProjectAssetsToLead(
    {
      name: "Meghna",
      primary_project_name: "Riyasat Mahal",
      message_body: "Send brochure",
    },
    "the-grand-riyasat",
  );
  const out = buildBrochureResendReply(lead, "the-grand-riyasat", { alreadySent: true });
  assert.ok(out.includes(RIYASAT_BROCHURE), `brochure URL missing:\n${out}`);
  assert.doesNotMatch(out, /pehle hi bhej diya|upar wale messages/i);
});

test("threadContainsBrochureUrl detects prior send", () => {
  const thread = `Vaani: Yeh lo brochure\n${RIYASAT_BROCHURE}`;
  assert.equal(threadContainsBrochureUrl(thread, RIYASAT_BROCHURE), true);
});

test("wantsSalespersonContact matches explicit phone ask", () => {
  assert.equal(wantsSalespersonContact("Send me salesperson phone no"), true);
  assert.equal(wantsSalespersonContact("location send karo"), false);
});

test("salesperson phone ask returns specialist not map-only", () => {
  const lead = applyProjectAssetsToLead(
    {
      name: "Harshit Divekar Ji",
      message_body: "Send me salesperson phone no",
      primary_project_name: "The Grand Riyasat",
    },
    "the-grand-riyasat",
  );
  const mapOnly =
    "📍 The Grand Riyasat\nSuper Corridor, Indore\n\n🗺️ Google Maps:\nhttps://maps.app.goo.gl/qARLDh4BzQHEtEAYA";
  const out = enforceSalespersonContactRequest(mapOnly, lead);
  assert.match(out, /Anil Sindhiya/i);
  assert.match(out, /\+91\s*98934\s*12663|9893412663/);
  assert.ok(!out.includes("maps.app.goo.gl"));
  const loc = enforceProjectLocation(mapOnly, lead);
  assert.equal(loc, mapOnly);
});

test("calling time does not trigger dono brochure bundle", () => {
  assert.equal(wantsCallingTime("Calling time"), true);
  const thread =
    "Customer: Dono\nVaani: commercial?\nCustomer: Calling time";
  assert.equal(wantsMultipleBrochures("Calling time", thread), false);
  const lead = applyProjectAssetsToLead(
    { name: "5151", primary_project_name: "Singapore Miracle", message_body: "Calling time" },
    "singapore-miracle",
  );
  const out = buildCallingTimeReply(lead);
  assert.match(out, /Nayan Vagrecha|call karenge/i);
  assert.ok(!out.includes("Dono projects ke brochure"));
});

test("broker catalog pick 1 maps to One Street", () => {
  const thread =
    "Vaani: SSG ke active projects — Aapke clients ke liye:\n1) Singapore One Street — LIG Square commercial";
  const lead = {
    name: "Aadi Agrawal",
    form_kind: "brokers",
    primary_project_name: "Brokers Form",
    message_body: "1",
  };
  assert.equal(resolveBrokerCatalogPick("1", thread), "singapore-one-street");
  const out = buildBrokerCatalogPickReply(applyProjectAssetsToLead(lead, "singapore-one-street"), "singapore-one-street");
  assert.match(out, /Singapore One Street/i);
  assert.ok(!/Singapore Miracle/i.test(out));
  assert.ok(out.includes("drive.google.com"));
});

test("strips leaked replacement placeholders from reply boundaries", () => {
  const bad = `$1

😊 Hamare paas two premium plotted options hain:

1) *The Grand Virasat* (200 acres, 800+ families, 4000-*12000 sq ft* plots, Kanadiya side) aur 2) *The Grand Riyasat* (77 plots, *1800 sq ft* uniform, Super Corridor, 90% ready)$1

$2`;
  const out = stripLeakedReplacementPlaceholders(bad);
  assert.doesNotMatch(out, /\$\d+/);
  assert.match(out, /The Grand Virasat/);
  assert.match(out, /The Grand Riyasat/);
});

test("strips leaked placeholders glued directly onto words (live client-reported bug)", () => {
  const bad = `Bahut acha!
So you're interested in 1) 1) Singapore Marina - 3
BHK aur 4 BHK luxury apartments near Bombay
Hospital.
Aap kab site visit ke liye free hain - weekday ya weekend better rahega$1
$2 2) 2) Singapore Marina
Vijay Nagar, Indore
Hamare specialist Pooja Joshi site par milenge$1
$2 +91 74711 70193
Call karke apna time fix kar sakte ho.`;
  const out = stripLeakedReplacementPlaceholders(bad);
  assert.doesNotMatch(out, /\$\d+/);
  assert.doesNotMatch(out, /1\)\s+1\)/);
  assert.doesNotMatch(out, /2\)\s+2\)/);
  assert.match(out, /rahega\n/);
  assert.match(out, /milenge\n/);
  assert.match(out, /\+91 74711 70193/);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
