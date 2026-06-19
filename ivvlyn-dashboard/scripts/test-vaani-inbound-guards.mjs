/**
 * Meta form echo + inbound reply guard tests.
 * Run: node scripts/test-vaani-inbound-guards.mjs
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const guards = require("./vaani-inbound-guards.js");

const {
  isMetaFormEchoMessage,
  isRealCustomerFollowUp,
  shouldOverrideWithMetaFormEchoReply,
  buildMetaFormEchoShortReply,
  applyInboundReplyGuards,
  looksLikeVaaniIntroOpen,
  stripRepeatedHiOpener,
  enforceCallIntentReply,
  isSoftAcknowledgment,
  isInvestmentIntent,
  shouldOverrideWithInvestmentCrossSell,
  buildInvestmentCrossSellReply,
  shouldSuppressOutboundReply,
} = guards;

const metaLead = {
  name: "Drbhupendra Mandloi",
  stage: "contacted",
  primary_source: "meta_lead_form",
  primary_project_name: "Singapore Miracle",
  primary_salesperson_name: "Pooja Sharma",
  primary_salesperson_phone: "917471170193",
};

const mandloiThread = [
  "Customer: Meta Lead Form submission. Name: Drbhupendra Mandloi.",
  "Vaani: Namaste! Welcome to Sarthak Singapore Group.",
  "Vaani: Hi Drbhupendra! Main Vaani hoon, Sarthak Singapore Group se.",
].join("\n");

const ECHO_OUT =
  "Hello! I filled out your form and would like to know more about your business.\n\nFull name: Drbhupendra Mandloi\nAre you looking for Premium Amenities like Underground Electricity, Wide Roads, Royal Architect etc?:";
const ECHO_IN =
  "Hello! I filled in your form and would like to know more about your business.\n\nFull name: Drbhupendra Mandloi\nEmail: dr@test.com";

const cases = [
  {
    name: "detects filled out your form echo",
    fn: () => assert.equal(isMetaFormEchoMessage(ECHO_OUT, metaLead), true),
  },
  {
    name: "detects filled in your form variant",
    fn: () => assert.equal(isMetaFormEchoMessage(ECHO_IN, metaLead), true),
  },
  {
    name: "detects know more about your business with meta source",
    fn: () =>
      assert.equal(
        isMetaFormEchoMessage("Hi, I would like to know more about your business", metaLead),
        true,
      ),
  },
  {
    name: "rejects know more without meta source",
    fn: () =>
      assert.equal(
        isMetaFormEchoMessage("Hi, I would like to know more about your business", {}),
        false,
      ),
  },
  {
    name: "rejects real price question",
    fn: () =>
      assert.equal(isMetaFormEchoMessage("Price 4 1000 sq ft", metaLead), false),
  },
  {
    name: "rejects CTWA prefill",
    fn: () =>
      assert.equal(
        isMetaFormEchoMessage("Interested in Miracle, send me details #miracle", {}),
        false,
      ),
  },
  {
    name: "rejects short hi",
    fn: () => assert.equal(isMetaFormEchoMessage("Hi", metaLead), false),
  },
  {
    name: "real follow-up has price intent",
    fn: () => assert.equal(isRealCustomerFollowUp("Price 4 1000 sq ft"), true),
  },
  {
    name: "echo is not real follow-up",
    fn: () => assert.equal(isRealCustomerFollowUp(ECHO_OUT), false),
  },
  {
    name: "override when welcome already sent",
    fn: () => {
      const lead = { ...metaLead, message_body: ECHO_OUT };
      assert.equal(shouldOverrideWithMetaFormEchoReply(lead, mandloiThread, 4), true);
    },
  },
  {
    name: "override on meta source even if thread empty",
    fn: () => {
      const lead = { ...metaLead, message_body: ECHO_OUT };
      assert.equal(shouldOverrideWithMetaFormEchoReply(lead, "", 0), true);
    },
  },
  {
    name: "no override for price after welcome",
    fn: () => {
      const lead = { ...metaLead, message_body: "Price 4 1000 sq ft" };
      assert.equal(shouldOverrideWithMetaFormEchoReply(lead, mandloiThread, 5), false);
    },
  },
  {
    name: "short echo reply mentions project",
    fn: () => {
      const reply = buildMetaFormEchoShortReply(metaLead);
      assert.match(reply, /Drbhupendra/i);
      assert.match(reply, /Singapore Miracle/i);
      assert.ok(!/^Hi\b/i.test(reply), "no Hi greeting");
      assert.ok(!/^Thanks\b/i.test(reply), "no Thanks greeting");
    },
  },
  {
    name: "apply guards replaces bad Claude echo reply",
    fn: () => {
      const lead = { ...metaLead, message_body: ECHO_OUT };
      const badClaude =
        "Hi Drbhupendra! 😊 Perfect — 1000 sq ft plot at a prime location is an excellent choice.";
      const out = applyInboundReplyGuards(badClaude, lead, mandloiThread, 4);
      assert.match(out, /form receive ho gaya/i);
      assert.ok(!/1000 sq ft plot/i.test(out), "drops hallucinated plot pitch");
      assert.ok(!/^Hi\s+Drbhupendra/i.test(out));
    },
  },
  {
    name: "apply guards keeps price reply but strips hi",
    fn: () => {
      const lead = { ...metaLead, message_body: "Price 4 1000 sq ft" };
      const claude =
        "Hi Drbhupendra! 😊 Pricing 1000 sq ft plot ke liye location ke hisaab se vary karti hai.";
      const out = applyInboundReplyGuards(claude, lead, mandloiThread, 6);
      assert.match(out, /pricing|vary/i);
      assert.ok(!/^Hi\s+Drbhupendra/i.test(out));
    },
  },
  {
    name: "call intent gets specialist name",
    fn: () => {
      const lead = { ...metaLead, message_body: "Call" };
      const out = enforceCallIntentReply(
        "Hi Drbhupendra! 😊 Perfect — Uska number hai +91 74711 70193.",
        lead,
      );
      assert.match(out, /Pooja Sharma/i);
      assert.match(out, /74711\s*70193/);
      assert.ok(!/^Hi\s+Drbhupendra/i.test(out));
    },
  },
  {
    name: "SSP intro detected for strip",
    fn: () => {
      const intro =
        "Hi Drbhupendra! Main Vaani hoon, Sarthak Singapore Group se. Aapka interest dekh kar bahut khushi hui!";
      assert.equal(looksLikeVaaniIntroOpen(intro), true);
    },
  },
  {
    name: "strip hi on ongoing thread",
    fn: () => {
      const out = stripRepeatedHiOpener(
        "Hi Drbhupendra! 😊 Budget range kya hai?",
        metaLead,
        mandloiThread,
        4,
      );
      assert.ok(!/^Hi\s+Drbhupendra/i.test(out));
      assert.match(out, /Budget range/i);
    },
  },
  {
    name: "bunty soft ack trio suppresses reply",
    fn: () => {
      const buntyLead = {
        name: "buntyrathore282",
        primary_project_name: "Singapore Miracle",
        message_body: "Main dekh leta hu",
      };
      const buntyThread = [
        "Customer: Investment ke liye bataiye",
        "Vaani: Miracle investment acha hai flats ke liye.",
        "Customer: Ok",
        "Customer: Thanks",
        "Customer: Main dekh leta hu",
      ].join("\n");
      assert.equal(isSoftAcknowledgment("Ok"), true);
      assert.equal(isSoftAcknowledgment("Thanks"), true);
      assert.equal(isSoftAcknowledgment("Main dekh leta hu"), true);
      assert.equal(shouldSuppressOutboundReply(buntyLead, buntyThread), true);
      const out = applyInboundReplyGuards(
        "Bunty, site visit confirm kar lete hain! Saturday ya Sunday?",
        buntyLead,
        buntyThread,
        8,
      );
      assert.equal(out, "", "soft ack should produce no outbound text");
    },
  },
  {
    name: "investment ask triggers portfolio cross-sell",
    fn: () => {
      const buntyLead = {
        name: "buntyrathore282",
        primary_project_name: "Singapore Miracle",
        message_body: "Investment ke liye bataiye",
      };
      const weak =
        "Singapore Miracle investment angle mein bahut acha hai, Bunty! Flats bhi appreciation mein achche hain.";
      assert.equal(isInvestmentIntent("Investment ke liye bataiye"), true);
      assert.equal(shouldOverrideWithInvestmentCrossSell(buntyLead, "", weak), true);
      const cross = buildInvestmentCrossSellReply(buntyLead);
      assert.match(cross, /One Street/i);
      assert.match(cross, /Marina/i);
      assert.match(cross, /Miracle/i);
      assert.match(cross, /commercial/i);
    },
  },
  {
    name: "details request is not soft ack",
    fn: () => {
      assert.equal(isSoftAcknowledgment("Mujhe details dijiye"), false);
      assert.equal(shouldSuppressOutboundReply({ message_body: "Mujhe details dijiye" }, ""), false);
    },
  },
];

let passed = 0;
let failed = 0;
for (const c of cases) {
  try {
    c.fn();
    passed += 1;
    console.log(`  ✓ ${c.name}`);
  } catch (err) {
    failed += 1;
    console.error(`  ✗ ${c.name}`);
    console.error(`    ${err.message}`);
  }
}

console.log(`\nvaani inbound guards: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
