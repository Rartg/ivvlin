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
import { formatMessageBodyForDisplay } from "../src/lib/messaging/format-message-body";
import { mergeThreadMessagesByTime, isNearDuplicateThreadMessage } from "../src/lib/conversations/n8n-messages";

assert.equal(isCtwaPrefillMessage("Interested in Miracle, send me details #miracle"), true);
assert.equal(isCtwaPrefillMessage("One street ka rate kya hai"), false);
assert.equal(
  formatMessageBodyForDisplay(
    JSON.stringify({
      countryCode: "+91",
      phoneNumber: "9179444188",
      type: "Text",
      data: { message: "Hi Anish, site visit slot confirm kar doon?" },
    }),
  ),
  "Hi Anish, site visit slot confirm kar doon?",
);
assert.match(
  formatMessageBodyForDisplay(
    JSON.stringify({
      type: "Template",
      template: {
        name: "ssp_followup_properties",
        bodyValues: ["Anish", "We have premium options matching your interest."],
      },
    }),
  ),
  /Hope you are doing well\. We have premium options matching your interest\./,
);
assert.match(
  formatMessageBodyForDisplay('```json\n{"params":["Kuldeep","Two premium options match your client requirement."]}\n```'),
  /Hope you are doing well\. Two premium options match your client requirement\./,
);
assert.equal(
  formatMessageBodyForDisplay('Hi Ajay, readable follow-up.\n```json\n{"params":["Ajay","Singapore Marina","Raw params"]}\n```'),
  "Hi Ajay, readable follow-up.",
);
const duplicateFollowup = "Hi Chayan,\n\nQuick update on Singapore Marina: Premium inventory filling fast.\n\n- Vaani";
assert.equal(
  mergeThreadMessagesByTime(
    [
      {
        id: "msg",
        created_at: "2026-07-01T06:30:30.738Z",
        direction: "outbound",
        message: duplicateFollowup,
        is_automated: true,
        channel: "whatsapp",
        status: null,
      },
    ],
    [
      {
        id: "activity",
        created_at: "2026-07-01T06:30:31.116Z",
        direction: "outbound",
        message: duplicateFollowup,
        is_automated: true,
        channel: "whatsapp",
        status: null,
      },
    ],
  ).length,
  1,
);

const duplicateInbound = "Commercial chahiye indore mein";
assert.equal(
  mergeThreadMessagesByTime(
    [
      {
        id: "conv-in",
        created_at: "2026-07-05T10:01:02.000Z",
        direction: "inbound",
        message: duplicateInbound,
        is_automated: false,
        channel: "whatsapp",
        status: null,
      },
    ],
    [
      {
        id: "msg-in-1",
        created_at: "2026-07-05T10:01:00.000Z",
        direction: "inbound",
        message: duplicateInbound,
        is_automated: false,
        channel: "whatsapp",
        status: null,
      },
      {
        id: "msg-in-2",
        created_at: "2026-07-05T10:01:03.500Z",
        direction: "inbound",
        message: duplicateInbound,
        is_automated: false,
        channel: "whatsapp",
        status: null,
      },
    ],
  ).length,
  1,
);
assert.equal(
  isNearDuplicateThreadMessage(
    {
      id: "a",
      created_at: "2026-07-05T10:00:00.000Z",
      direction: "inbound",
      message: "Hi",
      is_automated: false,
      channel: "whatsapp",
    },
    {
      id: "b",
      created_at: "2026-07-05T10:05:00.000Z",
      direction: "inbound",
      message: "Hi",
      is_automated: false,
      channel: "whatsapp",
    },
  ),
  true,
);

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
