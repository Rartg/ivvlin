/**
 * Inbox surface message picker tests.
 * Run: npx tsx scripts/test-inbox-surface-message.ts
 */
import assert from "node:assert/strict";
import {
  isCtwaPrefillMessage,
  pickInboxSurfaceFromMessages,
  resolveInboxActivityTimestamp,
} from "../src/lib/inbox/inbox-surface-message";

assert.equal(isCtwaPrefillMessage("Interested in Miracle, send me details #miracle"), true);
assert.equal(isCtwaPrefillMessage("One street ka rate kya hai"), false);

const leadCreated = "2026-06-16T12:56:07.788Z";
const rows = [
  {
    message_body: "Interested in Miracle, send me details #miracle",
    created_at: "2026-06-17T05:55:25.158Z",
    direction: "inbound",
  },
  {
    message_body: "Interested in Miracle, send me details #miracle",
    created_at: "2026-06-17T05:35:38.222Z",
    direction: "inbound",
  },
  {
    message_body: "One street ka rate kya hai",
    created_at: "2026-06-16T13:58:05.315Z",
    direction: "inbound",
  },
];

const surface = pickInboxSurfaceFromMessages(rows, leadCreated);
assert.ok(surface);
assert.equal(surface.preview, "One street ka rate kya hai");
assert.equal(surface.last_activity_at, "2026-06-16T13:58:05.315Z");

const ts = resolveInboxActivityTimestamp(
  leadCreated,
  "Interested in Miracle, send me details #miracle",
  "2026-06-17T05:55:25.158Z",
);
assert.equal(ts, leadCreated);

const noiseRows = [
  {
    message_body: "...",
    created_at: "2026-06-17T16:11:01.188Z",
    direction: "inbound",
  },
  {
    message_body:
      "I appreciate you sharing this detailed scenario, but I notice the latest inbound message is missing",
    created_at: "2026-06-17T16:11:14.63Z",
    direction: "outbound",
  },
  {
    message_body: "Yeh lo brochure! Singapore Miracle",
    created_at: "2026-06-17T12:15:07.653Z",
    direction: "outbound",
  },
];
const noiseSurface = pickInboxSurfaceFromMessages(noiseRows, leadCreated);
assert.ok(noiseSurface);
assert.match(noiseSurface.preview, /brochure/i);
assert.equal(noiseSurface.last_activity_at, "2026-06-17T12:15:07.653Z");

console.log("inbox surface message: ok");
