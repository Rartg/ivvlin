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

console.log("vaani reply brevity: ok");
console.log("\nSample before (" + longWeekendQ.split(/\s+/).length + " words):");
console.log(longWeekendQ.slice(0, 120) + "...");
console.log("\nSample after (" + trimmed.split(/\s+/).length + " words):");
console.log(trimmed);
