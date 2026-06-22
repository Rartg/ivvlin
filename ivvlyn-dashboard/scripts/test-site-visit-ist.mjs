#!/usr/bin/env node
/** Site visit IST formatting + soft-window parsing (no network). */

import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

// Compile TS modules via tsx dynamic import
const { formatSiteVisitDashboard, formatSiteVisitTimeIst } = await import(
  "../src/lib/site-visits/ist-time.ts"
);
const { parseSoftVisitWindowFromChat } = await import(
  "../src/lib/site-visits/parse-visit-from-chat.ts"
);

// 2026-06-23 11:00 AM IST = 05:30 UTC
const parthSlot = "2026-06-23T05:30:00.000Z";
assert.match(formatSiteVisitDashboard(parthSlot), /11:00\s*AM/i);
assert.match(formatSiteVisitDashboard(parthSlot), /23\s+Jun/i);
assert.match(formatSiteVisitTimeIst(parthSlot), /11:00\s*AM/i);

// Soft "kal dekh lenge" from anchor in IST evening → tomorrow 11 AM IST
const kalChat = [
  {
    message_body: "Kal site visit dekh lenge",
    created_at: "2026-06-20T14:00:00.000Z", // 7:30 PM IST
    direction: "inbound",
    sender_type: "lead",
  },
];
const soft = parseSoftVisitWindowFromChat(kalChat, "2026-06-20T14:00:00.000Z");
assert.ok(soft, "expected soft kal slot");
assert.equal(soft.toISOString(), "2026-06-21T05:30:00.000Z", "kal → next day 11 AM IST");

console.log("test-site-visit-ist: all passed");
