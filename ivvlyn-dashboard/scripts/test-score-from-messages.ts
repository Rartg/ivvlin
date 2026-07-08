#!/usr/bin/env tsx
import { scoreLeadFromMessages } from "../src/lib/leads/score-from-messages";
import { hasFirmVisitScheduleInThread } from "../src/lib/leads/visit-signals";
import { parseVisitScheduleFromChat } from "../src/lib/site-visits/parse-visit-from-chat";

function inbound(body: string, at = "2026-06-16T10:00:00Z") {
  return { direction: "inbound", message_body: body, created_at: at, sender_type: "lead" };
}

function outbound(body: string, at = "2026-06-16T10:01:00Z") {
  return { direction: "outbound", message_body: body, created_at: at, sender_type: "vaani_ai" };
}

let failed = 0;

function assert(name: string, cond: boolean) {
  if (!cond) {
    console.error("FAIL:", name);
    failed += 1;
  } else {
    console.log("ok:", name);
  }
}

const investmentThread = scoreLeadFromMessages(
  [
    inbound("Interested in Miracle. Please send me details."),
    inbound("Rate", "2026-06-16T10:05:00Z"),
    inbound("Sabhi bataiye", "2026-06-16T10:06:00Z"),
    inbound("Investment ke liye bataiye", "2026-06-16T10:07:00Z"),
    inbound("Mujhe details dijiye", "2026-06-16T10:08:00Z"),
  ],
  [outbound("Welcome brochure link")],
  { stage: "contacted", score: 27 },
);
assert("investment thread hot", investmentThread.score >= 70);

const callScore = scoreLeadFromMessages([inbound("Call")], [outbound("Hi")], { stage: "contacted", score: 25 });
assert("call intent hot", callScore.score >= 70);

const ctwaOnly = scoreLeadFromMessages(
  [inbound("Interested in Miracle, send me details #miracle")],
  [outbound("Hi, sharing details")],
  { stage: "new", score: 25 },
);
assert("ctwa prefill only stays cold", ctwaOnly.score === 25 && ctwaOnly.status === "cold");
assert("ctwa prefill only has no real inbound replies", ctwaOnly.inbound_count === 0 && ctwaOnly.last_reply_at === null);

const metaEchoOnly = scoreLeadFromMessages(
  [inbound("Meta Lead Form submission. Name: Ravi. Project: Miracle")],
  [outbound("Hi, sharing details")],
  { stage: "new", score: 25 },
);
assert("meta form echo only stays cold", metaEchoOnly.score === 25 && metaEchoOnly.status === "cold");

const satAfternoon = hasFirmVisitScheduleInThread([
  inbound("Weekend", "2026-06-14T09:00:00Z"),
  inbound("Saturday", "2026-06-14T09:01:00Z"),
  inbound("दोपहर", "2026-06-14T09:02:00Z"),
  inbound("Ok", "2026-06-14T09:03:00Z"),
  outbound("Perfect! Saturday afternoon 2 PM site visit confirm.", "2026-06-14T09:04:00Z"),
]);
assert("saturday afternoon thread", satAfternoon);

const kalMorning = hasFirmVisitScheduleInThread([
  inbound("Kl", "2026-06-15T08:00:00Z"),
  inbound("Ok", "2026-06-15T08:02:00Z"),
  outbound("Kal subah 11 baje site visit confirm ho jayega.", "2026-06-15T08:04:00Z"),
]);
assert("kal morning thread", kalMorning);

const slot = parseVisitScheduleFromChat(
  [inbound("Saturday", "2026-06-14T09:01:00Z"), inbound("दोपहर", "2026-06-14T09:02:00Z")],
  "2026-06-14T09:00:00Z",
);
assert("parse saturday afternoon slot", slot != null);

if (failed) {
  console.error(`${failed} test(s) failed`);
  process.exit(1);
}
console.log("All score/visit tests passed");
