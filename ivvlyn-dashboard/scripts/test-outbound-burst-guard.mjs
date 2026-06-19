/**
 * Outbound burst coalescing logic tests (mirrors patch_outbound_cooldown_guard.py v7).
 * Run: node scripts/test-outbound-burst-guard.mjs
 */
import assert from "node:assert/strict";

const RAPID_BURST_MS = 4000;

function isDeferralAck(text) {
  const s = String(text || "").trim();
  if (!s) return false;
  const low = s.toLowerCase().replace(/[!.,?]/g, "").replace(/\s+/g, " ").trim();
  if (/^(main|mein)\s+dekh\s+let[ai]\s+hu$/.test(low)) return true;
  return false;
}

function simulateClaim(claims, leadUuid, inboundText, wamid, nowMs) {
  if (isDeferralAck(inboundText)) {
    return { send: false, reason: "soft_ack_skip" };
  }
  if (wamid) {
    const msgId = `outbound:${leadUuid}:${wamid}`;
    if (claims.has(msgId)) return { send: false, reason: "duplicate_outbound" };
    claims.add(msgId);
    return { send: true, reason: "claimed" };
  }
  const burstId = `outbound:${leadUuid}:rapid:${Math.floor(nowMs / RAPID_BURST_MS)}`;
  if (claims.has(burstId)) return { send: false, reason: "burst_coalesce" };
  claims.add(burstId);
  return { send: true, reason: "claimed" };
}

const lead = "f9101b32-f8cc-4702-9f57-18892da901db";
const claims = new Set();
const t0 = Date.parse("2026-06-19T04:07:30.000Z");

assert.equal(simulateClaim(claims, lead, "Main dekh leta hu", "w1", t0).send, false);
assert.equal(simulateClaim(claims, lead, "Mujhe details dijiye", "w2", t0 + 1000).send, true);
assert.equal(simulateClaim(claims, lead, "Mujhe LIG details chahiye", "w3", t0 + 19000).send, true);
assert.equal(simulateClaim(claims, lead, "Haa", "w4", t0 + 23000).send, true);
assert.equal(simulateClaim(claims, lead, "Thanks", "w5", t0 + 8000).send, true);

let dup = simulateClaim(claims, lead, "Mujhe details dijiye", "w2", t0 + 9000);
assert.equal(dup.send, false);
assert.equal(dup.reason, "duplicate_outbound");

console.log("outbound burst guard v7: ok");
