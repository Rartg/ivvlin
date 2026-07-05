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
  isMetaBrokerLead,
  buildShortAcknowledgementReply,
  makeReplyNonRepeating,
  shouldSuppressMetaFormEchoAfterWelcome,
  isAffirmativeToRecentAsk,
  buildMultiBrochureBundle,
  wantsMultipleBrochures,
  countDistinctBrochureUrls,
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
const welcomeWithBrochureThread = [
  "Customer: Meta Lead Form submission. Name: C H O U D H A R Y.",
  "Vaani: Namaste! Welcome to Sarthak Singapore Group — where trust meets excellence.",
  "Vaani: Hi C! Main Vaani hoon, Sarthak Singapore Group se. Singapore Marina premium project hai. Yeh lo brochure — saari details isme hain: https://drive.google.com/file/d/1ktab6kgQSJqD2nFhlKThlQB6p-j7m5YN/view",
].join("\n");

const ECHO_CHOUDHARY = "Hello! I filled in your form and would like to know more about your business.";

const cases = [
  {
    name: "meta broker form lead is suppressed",
    fn: () => {
      const lead = {
        name: "Broker Lead",
        source: "meta_lead_form",
        form_id: "1545979390490154",
        form_kind: "brokers",
        project_slug: "brokers-form",
        primary_project_name: "Brokers Form",
        message_body: "Hello! I filled out your form and would like to know more about your business.",
      };
      assert.equal(isMetaBrokerLead(lead), true);
      const out = applyInboundReplyGuards("Hi Broker! Main Vaani hoon.", lead, "", 0);
      assert.equal(out, "", "must not send Vaani replies to Meta broker form leads");
    },
  },
  {
    name: "non-meta broker keyword is not suppressed by broker gate",
    fn: () => {
      const lead = {
        name: "Channel Partner",
        source: "whatsapp_inbound",
        primary_project_name: "Broker discussion",
        message_body: "Marina details chahiye",
      };
      assert.equal(isMetaBrokerLead(lead), false);
    },
  },
  {
    name: "detects filled out your form echo",
    fn: () => assert.equal(isMetaFormEchoMessage(ECHO_OUT, metaLead), true),
  },
  {
    name: "detects filled in your form variant",
    fn: () => assert.equal(isMetaFormEchoMessage(ECHO_CHOUDHARY, metaLead), true),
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
    name: "no override when welcome already sent",
    fn: () => {
      const lead = { ...metaLead, message_body: ECHO_OUT };
      assert.equal(shouldOverrideWithMetaFormEchoReply(lead, mandloiThread, 4), false);
      assert.equal(shouldSuppressMetaFormEchoAfterWelcome(lead, mandloiThread, 4), true);
    },
  },
  {
    name: "suppress echo after welcome with brochure (CHOUDHARY case)",
    fn: () => {
      const lead = {
        name: "C H O U D H A R Y",
        stage: "contacted",
        primary_source: "meta_lead_form",
        primary_project_name: "Singapore Marina",
        message_body: ECHO_CHOUDHARY,
      };
      assert.equal(shouldSuppressMetaFormEchoAfterWelcome(lead, welcomeWithBrochureThread, 3), true);
      const out = applyInboundReplyGuards("C, form receive ho gaya!", lead, welcomeWithBrochureThread, 3);
      assert.equal(out, "", "must not send form receive after welcome");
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
    name: "apply guards suppresses echo when welcome already sent",
    fn: () => {
      const lead = { ...metaLead, message_body: ECHO_OUT };
      const badClaude =
        "Hi Drbhupendra! 😊 Perfect — 1000 sq ft plot at a prime location is an excellent choice.";
      const out = applyInboundReplyGuards(badClaude, lead, mandloiThread, 4);
      assert.equal(out, "", "suppress duplicate form echo after welcome");
    },
  },
  {
    name: "apply guards replaces bad Claude echo when no prior welcome",
    fn: () => {
      const lead = { ...metaLead, message_body: ECHO_OUT };
      const badClaude =
        "Hi Drbhupendra! 😊 Perfect — 1000 sq ft plot at a prime location is an excellent choice.";
      const out = applyInboundReplyGuards(badClaude, lead, "", 0);
      assert.match(out, /form receive ho gaya/i);
      assert.ok(!/1000 sq ft plot/i.test(out), "drops hallucinated plot pitch");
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
    name: "bunty soft ack trio gets short acknowledgement, not silence",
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
      assert.match(out, /noted|ready|message/i, "soft ack should produce short outbound text");
      assert.doesNotMatch(out, /Saturday ya Sunday/i, "soft ack should not repeat the full CTA");
    },
  },
  {
    name: "repeated site visit reply is replaced with short acknowledgement",
    fn: () => {
      const lead = {
        name: "Adesh",
        message_body: "Ha",
        primary_salesperson_name: "Priyanka",
      };
      const repeated =
        "Adesh, perfect! 23 ko 4 baje Singapore One Street aur Singapore Marina dono projects dekh loge. Priyanka aapka intezaar karengi — +91 74711 44333.";
      const thread = [
        "Customer: Kaise",
        "Vaani: Adesh, 23 ko 4 baje Singapore One Street par aa jana. Priyanka aapka intezaar karengi — +91 74711 44333.",
        "Customer: Ha",
      ].join("\n");
      const out = makeReplyNonRepeating(repeated, lead, thread);
      assert.match(out, /Noted|Bilkul/i);
      assert.doesNotMatch(out, /23 ko 4 baje Singapore One Street aur Singapore Marina/i);
      assert.ok(buildShortAcknowledgementReply(lead, thread).length > 10);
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
    name: "Haa after brochure question is not suppressed",
    fn: () => {
      const thread = [
        "Customer: View Commercial",
        "Vaani: Ya dono ke liye brochure chahiye?",
        "Customer: Haa",
      ].join("\n");
      assert.equal(isAffirmativeToRecentAsk(thread, "Haa"), true);
      assert.equal(shouldSuppressOutboundReply({ message_body: "Haa" }, thread), false);
      const out = applyInboundReplyGuards("", { name: "rishi", message_body: "Haa" }, thread, 4);
      assert.ok(out.includes("brochure") || out.includes("drive.google"), out);
    },
  },
  {
    name: "LIG details request is not suppressed",
    fn: () => {
      assert.equal(
        shouldSuppressOutboundReply({ message_body: "Mujhe LIG wale project ki bhi details chahiye" }, ""),
        false,
      );
      const out = applyInboundReplyGuards(
        "",
        { name: "shivi", message_body: "Mujhe LIG wale project ki bhi details chahiye" },
        "Customer: Interested in Miracle\nVaani: brochure sent",
        3,
      );
      assert.match(out, /One Street|LIG/i);
    },
  },
  {
    name: "dono projects sends two distinct brochure URLs",
    fn: () => {
      const thread = [
        "Customer: View Commercial",
        "Vaani: One Street aur Miracle dono mein premium options. Ya dono ke liye brochure chahiye?",
        "Customer: Haa brochure bhej do dono projects ka",
      ].join("\n");
      const lead = {
        name: "rishi Bhargave",
        message_body: "Haa brochure bhej do dono projects ka",
        primary_brochure_url: "https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing",
      };
      assert.equal(wantsMultipleBrochures(lead.message_body, thread), true);
      const bundle = buildMultiBrochureBundle(lead, thread);
      assert.equal(countDistinctBrochureUrls(bundle), 2, bundle);
      assert.match(bundle, /1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW/);
      assert.match(bundle, /194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/);
      assert.doesNotMatch(bundle, /Marina|Oracle/i);
    },
  },
  {
    name: "send all brochure sends full SSP catalog",
    fn: () => {
      const lead = {
        name: "Lead",
        message_body: "Please send all brochure",
        primary_brochure_url: "https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing",
        primary_project_name: "Singapore Miracle",
      };
      assert.equal(wantsMultipleBrochures(lead.message_body, ""), true);
      const bundle = buildMultiBrochureBundle(lead, "");
      assert.ok(countDistinctBrochureUrls(bundle) >= 4, `expected multiple brochures, got: ${bundle.slice(0, 200)}`);
      assert.match(bundle, /Saare SSP projects/i);
      assert.match(bundle, /Miracle/i);
      assert.match(bundle, /One Street|LIG/i);
    },
  },
  {
    name: "broucer typo triggers mandatory brochure",
    fn: () => {
      const out = applyInboundReplyGuards(
        "",
        {
          name: "baba",
          message_body: "Broucer",
          primary_brochure_url: "https://drive.google.com/file/d/1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM/view",
          primary_project_name: "Oracle City",
        },
        "",
        1,
      );
      assert.match(out, /brochure|drive\.google/i);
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
