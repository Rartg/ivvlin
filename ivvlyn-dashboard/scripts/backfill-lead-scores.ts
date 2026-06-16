#!/usr/bin/env tsx
/**
 * Recompute and persist score/status/stage for all leads from message history.
 *
 * Usage:
 *   npx tsx scripts/backfill-lead-scores.ts
 *   npx tsx scripts/backfill-lead-scores.ts --client=370d4053-be24-4368-8f8b-68d8d9da4b03
 *   npx tsx scripts/backfill-lead-scores.ts --dry-run
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { scoreLeadFromMessages } from "../src/lib/leads/score-from-messages";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function loadEnvLocal() {
  const p = resolve(root, ".env.local");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i === -1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
}

loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const defaultClient =
  process.env.SSP_CLIENT_ID?.trim() || "370d4053-be24-4368-8f8b-68d8d9da4b03";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const clientArg = args.find((a) => a.startsWith("--client="));
const clientId = clientArg?.split("=")[1]?.trim() || defaultClient;

if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false } });

async function main() {
  const { data: leads, error } = await db
    .from("leads")
    .select("id, lead_id, name, phone, score, status, stage")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  if (!leads?.length) {
    console.log("No leads for client", clientId);
    return;
  }

  console.log(`Backfilling ${leads.length} lead(s) for client ${clientId}${dryRun ? " [dry-run]" : ""}`);

  let updated = 0;
  for (const lead of leads) {
    const { data: msgs } = await db
      .from("messages")
      .select("direction, message_body, created_at")
      .eq("lead_id", lead.id)
      .order("created_at", { ascending: true });

    const inbound = (msgs ?? []).filter((m) => {
      const d = String(m.direction ?? "").toLowerCase();
      return d === "inbound" || d === "in";
    });
    const outbound = (msgs ?? []).filter((m) => {
      const d = String(m.direction ?? "").toLowerCase();
      return d !== "inbound" && d !== "in";
    });

    const scored = scoreLeadFromMessages(inbound, outbound, lead);

    const patch = {
      score: scored.score,
      status: scored.status,
      stage: scored.stage,
      bhk_preference: scored.bhk_preference,
      location_preference: scored.location_preference,
      budget: scored.budget,
      last_reply_at: scored.last_reply_at,
      last_customer_message_at: scored.last_reply_at,
    };

    const changed =
      lead.score !== scored.score ||
      String(lead.status) !== scored.status ||
      String(lead.stage) !== scored.stage;

    console.log(
      `${lead.lead_id} ${lead.phone ?? ""} ${lead.name ?? ""}: ${lead.score}→${scored.score} ${lead.status}→${scored.status} stage→${scored.stage} inbound=${scored.inbound_count}`,
    );

    if (!changed && !scored.bhk_preference && !scored.location_preference) continue;

    if (dryRun) {
      updated += 1;
      continue;
    }

    const { error: upErr } = await db.from("leads").update(patch).eq("id", lead.id);
    if (upErr) {
      console.error("  PATCH failed:", upErr.message);
      continue;
    }
    updated += 1;
  }

  console.log(`Done. ${updated} lead(s) ${dryRun ? "would be " : ""}updated.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
