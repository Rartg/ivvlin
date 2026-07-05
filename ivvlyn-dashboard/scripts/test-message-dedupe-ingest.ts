#!/usr/bin/env npx tsx
/**
 * Live dedupe test: double-ingest same Interakt inbound + verify thread shows one bubble.
 * Usage: npx tsx scripts/test-message-dedupe-ingest.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { loadMergedThreadForLead } from "../src/lib/conversations/load-thread";
import { insertLeadMessage } from "../src/lib/messaging/log-lead-message";
import { isNearDuplicateThreadMessage } from "../src/lib/conversations/n8n-messages";

function loadEnvLocal() {
  const p = resolve(__dirname, "../.env.local");
  try {
    for (const line of readFileSync(p, "utf8").split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#") || !t.includes("=")) continue;
      const [k, ...rest] = t.split("=");
      const v = rest.join("=").trim().replace(/^["']|["']$/g, "");
      if (!process.env[k.trim()]) process.env[k.trim()] = v;
    }
  } catch {
    /* optional */
  }
}

loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const clientId = process.env.SSP_CLIENT_ID ?? "370d4053-be24-4368-8f8b-68d8d9da4b03";

if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const svc = createClient(url, key, { auth: { persistSession: false } });

async function main() {
  const leadId = "L-524187";
  const leadUuid = "7d81d6f3-67e9-4a5f-bcab-9cc624fe95a6";
  const providerId = `dedupe-test-${Date.now()}`;
  const body = `Dedupe probe ${providerId}`;

  const first = await insertLeadMessage(svc, {
    leadUuid,
    message_body: body,
    direction: "inbound",
    sender_type: "lead",
    provider_message_id: providerId,
  });
  assert.equal(first.ok, true);
  assert.equal(first.duplicate, undefined);

  const second = await insertLeadMessage(svc, {
    leadUuid,
    message_body: body,
    direction: "inbound",
    sender_type: "lead",
    provider_message_id: providerId,
  });
  assert.equal(second.ok, true);
  assert.equal(second.duplicate, true);
  assert.equal(second.id, first.id);

  const thread = await loadMergedThreadForLead(svc, svc, clientId, leadId, leadUuid);
  const inboundMatches = thread.filter(
    (m) => m.direction === "inbound" && m.message.includes("Dedupe probe"),
  );
  assert.equal(inboundMatches.length, 1, `expected 1 inbound probe, got ${inboundMatches.length}`);

  const fake = {
    id: "x",
    created_at: new Date().toISOString(),
    direction: "inbound" as const,
    message: body,
    is_automated: false,
    channel: "whatsapp" as const,
    status: null,
  };
  assert.equal(
    inboundMatches.filter((m) => isNearDuplicateThreadMessage(m, fake)).length,
    1,
  );

  await svc.from("messages").delete().eq("id", first.id);

  console.log("message dedupe ingest: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
