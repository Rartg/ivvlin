/**
 * Outbound burst coalescing logic tests (mirrors patch_outbound_cooldown_guard.py v6).
 * Run: node scripts/test-outbound-burst-guard.mjs
 */
import assert from "node:assert/strict";

const BURST_MS = 120000;

function isSoftAcknowledgment(text) {
  const s = String(text || "").trim();
  if (!s) return true;
  const low = s.toLowerCase().replace(/[!.,?]/g, "").replace(/\s+/g, " ").trim();
  if (/^(ok|okay|thanks|thank you|thnx|thx|sure|fine|got it|noted|theek|thik hai|accha|achha|haan|ji|hmm|hm)$/.test(low)) {
    return true;
  }
  if (/^(main|mein)\s+dekh\s+let[ai]\s+hu$/.test(low)) return true;
  return false;
}

function simulateBurstClaim(claims, leadUuid, inboundText, nowMs) {
  if (isSoftAcknowledgment(inboundText)) {
    return { send: false, reason: "soft_ack_skip" };
  }
  const burstId = `outbound:${leadUuid}:burst:${Math.floor(nowMs / BURST_MS)}`;
  if (claims.has(burstId)) {
    return { send: false, reason: "burst_coalesce" };
  }
  claims.add(burstId);
  return { send: true, reason: "claimed" };
}

const lead = "f9101b32-f8cc-4702-9f57-18892da901db";
const claims = new Set();
const t0 = Date.parse("2026-06-19T04:07:30.000Z");

let r1 = simulateBurstClaim(claims, lead, "Ok", t0);
assert.equal(r1.send, false);
assert.equal(r1.reason, "soft_ack_skip");

let r2 = simulateBurstClaim(claims, lead, "Mujhe details dijiye", t0 + 1000);
assert.equal(r2.send, true);

let r3 = simulateBurstClaim(claims, lead, "Thanks", t0 + 8000);
assert.equal(r3.send, false);
assert.equal(r3.reason, "soft_ack_skip");

let r4 = simulateBurstClaim(claims, lead, "Main dekh leta hu", t0 + 10000);
assert.equal(r4.send, false);

let r5 = simulateBurstClaim(claims, lead, "Investment ke liye bataiye", t0 + 12000);
assert.equal(r5.send, false);
assert.equal(r5.reason, "burst_coalesce");

let r6 = simulateBurstClaim(claims, lead, "Rate kya hai", t0 + BURST_MS + 1000);
assert.equal(r6.send, true);

console.log("outbound burst guard: ok");
