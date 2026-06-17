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

console.log("inbox surface message: ok");
