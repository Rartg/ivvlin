/**
 * Vaani reply brevity + anti-repeat tests (mirrors parse-enhanced-reply-minimal.js helpers).
 * Run: node scripts/test-vaani-reply-brevity.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(root, "parse-enhanced-reply-minimal.js"), "utf8");
const part1 = src.split("let response = $input.first().json")[0];
const fnStart = src.indexOf("function formatSpPhone");
const fnEnd = src.indexOf("function enforceProjectMedia");
const part2 = src.slice(fnStart, fnEnd);
// eslint-disable-next-line no-new-func
const fn = new Function(`${part1}${part2}; return {
  trimToMaxWords, stripDuplicateBlocks, applyBrevityAndDedupe,
  enforceProjectSalesperson, shouldApplyIntroStrip,
  isVisitDetailsBundleTurn, enforceSiteVisitDetailsBundle, threadHasVisitDetailsBundle,
  looksLikeVaaniIntroOpen, buildMetaFormEchoShortReply, enforceCallIntentReply,
  polishWhatsAppLayout,
  wantsBudgetFitReply, buildBudgetFitReply, enforceSalespersonContactRequest,
  wantsSqftRequirementReply, buildSqftRequirementReply,
  shouldSuppressNearDuplicateInbound,
};`);
const {
  trimToMaxWords,
  stripDuplicateBlocks,
  applyBrevityAndDedupe,
  enforceProjectSalesperson,
  shouldApplyIntroStrip,
  isVisitDetailsBundleTurn,
  enforceSiteVisitDetailsBundle,
  threadHasVisitDetailsBundle,
  looksLikeVaaniIntroOpen,
  buildMetaFormEchoShortReply,
  enforceCallIntentReply,
  polishWhatsAppLayout,
  wantsBudgetFitReply,
  buildBudgetFitReply,
  enforceSalespersonContactRequest,
  wantsSqftRequirementReply,
  buildSqftRequirementReply,
  shouldSuppressNearDuplicateInbound,
} = fn();

const vivekThread = [
  "Customer: Interested in Miracle, send me details #miracle.",
  "Vaani: Hi Vivek! Main Vaani hoon... brochure link...",
  "Customer: Commercial space",
  "Vaani: Great! Showroom dekh rahe ho ya office space?",
  "Customer: Shop",
  "Vaani: Perfect, Vivek! shops 335 sq ft... budget range?",
  "Customer: 335 SqFt",
  "Vaani: Perfect! 335 sq ft shop is ideal... what's your budget?",
  "Customer: 50 Lacs",
  "Vaani: 50 lacs solid budget... visit kar sakte ho?",
  "📍 Singapore Miracle — Navlakha Square",
  "🗺️ Google Maps: https://maps.app.goo.gl/3eH1ySeSxVbbxaVp6",
  "Hamare specialist Nayan Vagrecha — +91 74711 85956",
].join("\n");

const lead = {
  name: "Vivek Mishra",
  stage: "contacted",
  brochure_sent: true,
  message_body: "Weekend",
  primary_map_link: "https://maps.app.goo.gl/3eH1ySeSxVbbxaVp6",
  primary_location_text: "Navlakha Square, Indore",
  primary_salesperson_name: "Nayan Vagrecha",
  primary_salesperson_phone: "917471185956",
};

const longWeekendQ =
  "Perfect, Vivek! 😊 Kaun sa weekend — is weekend ya next weekend? Main Aapke liye confirm kar deti hoon. Nayan Vagrecha hamare Miracle specialist hain — unka number hai +91 74711 85956. Aap directly inhe call kar sakte ho. Navlakha location ka map: https://maps.app.goo.gl/3eH1ySeSxVbbxaVp6 Kab aap site visit ke liye ready ho?";

const trimmed = applyBrevityAndDedupe(longWeekendQ, lead, vivekThread, 10);
assert.ok(trimmed.split(/\s+/).length <= 50, `too long: ${trimmed.split(/\s+/).length} words`);
assert.ok(!/maps\.app\.goo\.gl/i.test(trimmed), "should drop duplicate map");
assert.ok(!/74711\s*85956/.test(trimmed), "should drop duplicate specialist phone");
assert.ok(!/^Perfect,\s+Vivek/i.test(trimmed), "should drop repetitive Perfect opener");

const spOnly = enforceProjectSalesperson(
  "Kaun sa weekend prefer karenge — is weekend ya next?",
  lead,
  vivekThread + "\nVaani: Nayan Vagrecha +91 74711 85956",
);
assert.ok(!/74711\s*85956/.test(spOnly), "questions should not append specialist");

const confirm = enforceProjectSalesperson(
  "Sunday 10 AM confirm — Nayan aapko site par receive karenge.",
  lead,
  vivekThread,
);
assert.ok(/receive karenge/i.test(confirm), "visit confirm should keep receive line");
assert.ok(
  /Nayan Vagrecha/i.test(confirm) || /Nayan aapko site par receive/i.test(confirm),
  "confirm keeps specialist context without re-pasting contact",
);

const wc = trimToMaxWords(
  "One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty.",
  12,
);
assert.ok(wc.split(/\s+/).length <= 12, "word trim");

assert.equal(shouldApplyIntroStrip(lead, vivekThread, 10), true);

assert.equal(threadHasVisitDetailsBundle(vivekThread, lead), true);
assert.equal(isVisitDetailsBundleTurn(lead, vivekThread, longWeekendQ), false);

const mandloiLead = {
  name: "Drbhupendra Mandloi",
  stage: "contacted",
  brochure_sent: false,
  message_body: "Call",
  primary_salesperson_name: "Pooja Sharma",
  primary_salesperson_phone: "917471170193",
};
const mandloiThread = [
  "Customer: Meta Lead Form submission. Name: Drbhupendra Mandloi.",
  "Vaani: Namaste! Welcome to Sarthak Singapore Group.",
  "Vaani: Hi Drbhupendra! Main Vaani hoon, Sarthak Singapore Group se.",
  "Customer: Hello! I filled out your form and would like to know more about your business.",
].join("\n");

const sspIntro =
  "Hi Drbhupendra! Main Vaani hoon, Sarthak Singapore Group se. Aapka interest dekh kar bahut khushi hui! Hum Indore ke most trusted developers hain.";
assert.ok(looksLikeVaaniIntroOpen(sspIntro), "SSP Vaani intro should be detected");

const echoReply = buildMetaFormEchoShortReply({
  name: "Drbhupendra Mandloi",
  primary_project_name: "Singapore Miracle",
});
assert.ok(/form receive ho gaya/i.test(echoReply), "meta echo short reply");
assert.ok(!/^Hi\b/i.test(echoReply), "meta echo reply should not re-greet");
assert.ok(!/^Thanks\b/i.test(echoReply), "meta echo reply should not Thanks-greet");

const hiAgain = applyBrevityAndDedupe(
  "Hi Drbhupendra! 😊 Pricing 1000 sq ft plot ke liye location ke hisaab se vary karti hai.",
  { ...mandloiLead, message_body: "Price 4 1000 sq ft" },
  mandloiThread,
  6,
);
assert.ok(!/^Hi\s+Drbhupendra/i.test(hiAgain), "should strip repeated Hi opener");

const callReply = enforceCallIntentReply(
  "Hi Drbhupendra! 😊 Perfect — Uska number hai +91 74711 70193.",
  mandloiLead,
);
assert.ok(/Pooja Sharma/i.test(callReply), "call intent should name specialist");
assert.ok(/74711\s*70193/.test(callReply), "call intent should include phone");
assert.ok(!/^Hi\s+Drbhupendra/i.test(callReply), "call reply should not re-greet");

const duplicatedProjects = polishWhatsAppLayout(
  "Great, Harshit!\n\n😊 Hamare paas two premium apartment projects hain — 1) 1) *Singapore Marina* (3 BHK aur 4 BHK) aur 2) 2) *Singapore Miracle* (mixed-use, central Navlakha location).\n\nAap kaun sa area prefer karenge?",
  { name: "Harshit Divekar" },
);
assert.ok(!/\b1\)\s+1\)/.test(duplicatedProjects), "should collapse duplicated 1) project prefix");
assert.ok(!/\b2\)\s+2\)/.test(duplicatedProjects), "should collapse duplicated 2) project prefix");
assert.match(duplicatedProjects, /1\)\s+\*Singapore Marina\*/i, "should keep single Marina numbering");
assert.match(duplicatedProjects, /2\)\s+\*Singapore Miracle\*/i, "should keep single Miracle numbering");

const malformedBold = polishWhatsAppLayout(
  "Options:\n\n*1) *Singapore Marina** aur *2) *Singapore Miracle**",
  {},
);
assert.match(malformedBold, /1\)\s+\*Singapore Marina\*/i, "should repair malformed bold Marina numbering");
assert.match(malformedBold, /2\)\s+\*Singapore Miracle\*/i, "should repair malformed bold Miracle numbering");
assert.ok(!/\*1\)\s+\*/.test(malformedBold), "should not bold the number marker");

const apartmentThread = [
  "Customer: Apartments",
  "Vaani: Hamare paas two premium apartment projects hain — 1) *Singapore Marina* aur 2) *Singapore Miracle*. Aap kaun sa area prefer karenge, aur budget range kya hai?",
].join("\n");
const budgetLead = {
  name: "Harshit Divekar",
  message_body: "90 lakh",
  primary_project_name: "Singapore Miracle",
};
assert.equal(wantsBudgetFitReply("90 lakh"), true, "budget-only inbound should be handled as budget fit");
const budgetReply = buildBudgetFitReply(budgetLead, apartmentThread);
assert.match(budgetReply, /90 lakh budget noted/i, "budget reply should acknowledge budget");
assert.match(budgetReply, /Singapore Miracle/i, "budget reply should include inferred project");
assert.match(budgetReply, /weekday ya weekend/i, "budget reply should still move toward visit");

const spReply = enforceSalespersonContactRequest("", {
  name: "Harshit Divekar",
  message_body: "who is the salesperson",
  primary_project_name: "Singapore Miracle",
  primary_salesperson_name: "Nayan Vagrecha",
  primary_salesperson_phone: "917471185956",
});
assert.match(spReply, /Nayan Vagrecha/i, "salesperson identity reply should include name");
assert.match(spReply, /74711\s*85956/, "salesperson identity reply should include phone");
assert.match(spReply, /salesperson|specialist/i, "salesperson identity reply should answer the asked question");

const mixedBhkSpReply = enforceSalespersonContactRequest("📍 Singapore Miracle\nNavlakha Square, Indore", {
  name: "Harshit Divekar",
  message_body: "3 bhk, tell me salesperson name",
  primary_project_name: "Singapore Miracle",
  primary_salesperson_name: "Nayan Vagrecha",
  primary_salesperson_phone: "917471185956",
});
assert.match(mixedBhkSpReply, /Nayan Vagrecha/i, "mixed BHK + salesperson name ask should include name");
assert.match(mixedBhkSpReply, /74711\s*85956/, "mixed BHK + salesperson name ask should include phone");
assert.doesNotMatch(mixedBhkSpReply, /maps\.app\.goo\.gl|Google Maps/i, "mixed salesperson ask must not become map-only");

assert.equal(
  wantsSqftRequirementReply("Miko 500.600 squire feat ki retirement hai"),
  true,
  "typo-heavy 500-600 sqft requirement should be handled",
);
const sqftReply = buildSqftRequirementReply({
  name: "Niraj Badoniya",
  message_body: "Miko 500.600 squire feat ki retirement hai",
});
assert.match(sqftReply, /500-600 sq ft requirement noted/i, "sqft reply should acknowledge size");
assert.match(sqftReply, /Riyasat Mahal.*1800 sq ft/is, "sqft reply should explain Riyasat standard plot size");
assert.match(sqftReply, /Oracle City.*800\/1000\/1200 sq ft/is, "sqft reply should suggest smaller Oracle options");
assert.match(sqftReply, /residential plot.*commercial shop\/office/is, "sqft reply should ask the needed qualifier");

const duplicateThread = [
  "Customer: Apartments",
  "Vaani: Hamare paas Singapore Marina aur Singapore Miracle options hain. Budget range kya hai?",
  "Customer: Apartment",
].join("\n");
assert.equal(
  shouldSuppressNearDuplicateInbound({ message_body: "Apartment" }, duplicateThread),
  true,
  "near-duplicate inbound after answer should suppress second full reply",
);

const unansweredSalespersonThread = [
  "Customer: 3 bhk, tell me salesperson name",
  "Vaani: 📍 Singapore Miracle\nNavlakha Square, Indore\n\n🗺️ Google Maps:\nhttps://maps.app.goo.gl/3eH1ySeSxVbbxaVp6",
  "Customer: tell me salesperson name",
].join("\n");
assert.equal(
  shouldSuppressNearDuplicateInbound(
    {
      message_body: "tell me salesperson name",
      primary_salesperson_name: "Nayan Vagrecha",
      primary_salesperson_phone: "917471185956",
    },
    unansweredSalespersonThread,
  ),
  false,
  "repeat salesperson ask should not suppress if prior answer was only map",
);

console.log("vaani reply brevity: ok");
console.log("\nSample before (" + longWeekendQ.split(/\s+/).length + " words):");
console.log(longWeekendQ.slice(0, 120) + "...");
console.log("\nSample after (" + trimmed.split(/\s+/).length + " words):");
console.log(trimmed);
