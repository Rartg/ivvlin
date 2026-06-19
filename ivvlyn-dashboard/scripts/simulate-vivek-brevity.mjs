/**
 * Simulate full post-process pipeline on Vivek Mishra (L-868878) messages.
 * Run: node scripts/simulate-vivek-brevity.mjs
 */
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
    applyBrevityAndDedupe, enforceProjectSalesperson, isVisitDetailsBundleTurn,
    enforceSiteVisitDetailsBundle, threadHasVisitDetailsBundle,
  };`,
);
const {
  applyBrevityAndDedupe,
  enforceProjectSalesperson,
  isVisitDetailsBundleTurn,
  enforceSiteVisitDetailsBundle,
  threadHasVisitDetailsBundle,
} = fn();

const leadBase = {
  name: "Vivek Mishra",
  stage: "contacted",
  brochure_sent: true,
  primary_project_name: "Singapore Miracle",
  primary_location_text: "Navlakha Square, Indore",
  primary_map_link: "https://maps.app.goo.gl/3eH1ySeSxVbbxaVp6",
  primary_salesperson_name: "Nayan Vagrecha",
  primary_salesperson_phone: "917471185956",
};

const turns = [
  { customer: "Interested in Miracle, send me details #miracle", vaani: null },
  {
    customer: "Commercial space",
    vaani:
      "Hi Vivek! 😊 Main Vaani hoon, Sarthak Singapore Group se.\n\nSingapore Miracle hamare Navlakha mein ek premium mixed-use project hai — residential flats, showrooms, shops aur offices sab ek jagah. Central location, great connectivity, aur lifestyle amenities saath. Yeh lo brochure — saari details isme hain.\n\nhttps://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing\n\nAap apartment dekh rahe ho ya commercial space?",
  },
  {
    customer: "Shop",
    vaani:
      "Great! Miracle mein commercial options mein showrooms, shops aur offices sab available hain. Showroom dekh rahe ho ya office space? 😊",
  },
  {
    customer: "335 SqFt",
    vaani:
      "Perfect, Vivek! Miracle mein shops available hain — 335 to 340 sq ft size ke. Prime location on ground floor, great footfall, aur Navlakha Square ke paas hone se visibility bhi excellent hai. Aap kaunsa size aur budget range mein soch rahe ho?",
  },
  {
    customer: "50 Lacs",
    vaani:
      "Perfect, Vivek! 50 lacs is a solid budget for a 335 sq ft shop at Miracle. The location is prime — Navlakha Square mein great footfall aur visibility. \n\nExact pricing aur available inventory details hamare sales team ke paas hain. Ek baar site dekhna best rahega — in person the whole setup aur neighborhood feel apne aap clear ho jayega. Aap weekday ya weekend mein visit kar sakte ho?",
  },
  {
    customer: "Weekend",
    vaani:
      "Great! 😊 Aap weekday prefer karenge ya weekend? Main Aapke liye visit confirm kar deti hoon. Miracle ka location Navlakha Square hai — prime retail area with excellent connectivity aur footfall. Hamare team Aapko receive karenge aur pura site dikhayenge. Kab aap free ho?\n\nOur specialist Nayan Vagrecha will meet you at the site — +91 74711 85956.",
  },
  {
    customer: "This weekend",
    vaani:
      "Perfect, Vivek! 😊 Kaun sa weekend — is weekend ya next weekend? Main Aapke liye confirm kar deti hoon. Nayan Vagrecha hamare Miracle specialist hain — unka number hai +91 74711 85956. Aap directly inhe call karke apna preferred time fix kar sakte ho, ya main Aapke liye setup kar sakti hoon. Navlakha location ka map: https://maps.app.goo.gl/3eH1ySeSxVbbxaVp6 Kab aap site visit ke liye ready ho?",
  },
  {
    customer: "Sunday",
    vaani:
      "Wonderful, Vivek! 😊 Upcoming Sunday it is. Main Aapke liye Nayan se confirm karwa deti hoon. Nayan Vagrecha hamare Miracle specialist hain aur woh Aapko Sunday ko site par receive karenge. \n\nUnka number: +91 74711 85956\n\nAap directly inhe call kar sakte ho apna exact time fix karne ke liye, ya main message karke setup kar sakti hoon. Project location Navlakha Square hai — yeh raha map: https://maps.app.goo.gl/3eH1ySeSxVbbxaVp6\n\nVivek, Sunday ko site dekhne se saari cheezein clear ho jayengi — shops ka feel, footfall, aur neighborhood apne aap samajh aa jayega.",
  },
];

function processReply(raw, lead, threadBefore, msgCount) {
  const bundleTurn = isVisitDetailsBundleTurn(lead, threadBefore, raw);
  let out = applyBrevityAndDedupe(raw, lead, threadBefore, msgCount);
  if (bundleTurn) out = enforceSiteVisitDetailsBundle(out, lead);
  out = enforceProjectSalesperson(out, lead, threadBefore);
  return { out, bundleTurn };
}

let thread = "";
let msgCount = 0;

console.log("=== Vivek L-868878 — site visit bundle + brevity simulation ===\n");

for (const turn of turns) {
  thread += (thread ? "\n" : "") + `Customer: ${turn.customer}`;
  msgCount++;
  if (!turn.vaani) continue;

  const threadBefore = thread;
  const lead = { ...leadBase, message_body: turn.customer };
  const { out, bundleTurn } = processReply(turn.vaani, lead, threadBefore, msgCount);
  const beforeWc = turn.vaani.split(/\s+/).length;
  const afterWc = out.split(/\s+/).length;
  const hasBundle =
    /maps\.app\.goo\.gl/i.test(out) && /74711\s*85956/.test(out) && /Nayan Vagrecha/i.test(out);

  console.log(`--- Customer: "${turn.customer}" ${bundleTurn ? "[VISIT BUNDLE TURN]" : ""} ---`);
  console.log(`BEFORE (${beforeWc} words): ${turn.vaani.slice(0, 200)}${turn.vaani.length > 200 ? "…" : ""}`);
  console.log(`AFTER (${afterWc} words, bundle=${hasBundle}):`);
  console.log(out);
  console.log("");

  thread += `\nVaani: ${out}`;
  msgCount++;
}

console.log(
  "Thread has visit bundle after sim:",
  threadHasVisitDetailsBundle(thread, leadBase),
);
