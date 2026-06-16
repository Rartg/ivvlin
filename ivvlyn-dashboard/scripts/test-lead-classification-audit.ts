#!/usr/bin/env tsx
/**
 * Audit known SSP leads — score, stage, site visit schedule must match message history.
 * Run: npx tsx scripts/test-lead-classification-audit.ts
 */
import { readFileSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";
import { scoreLeadFromMessages } from "../src/lib/leads/score-from-messages";
import { parseAnyVisitScheduleFromChat } from "../src/lib/site-visits/parse-visit-from-chat";
import { temperatureFromScore } from "../src/lib/leads/temperature";
import { leadIsSiteVisitBucket } from "../src/lib/dashboard/pipeline-buckets";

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

const AUDIT_PHONES = ["6265447844", "8770461170"];

type AuditExpect = {
  phoneSuffix: string;
  minScore: number;
  temperature: "hot" | "warm";
  visitStage: boolean;
  needsSiteVisitRow: boolean;
};

const EXPECT: AuditExpect[] = [
  { phoneSuffix: "6265447844", minScore: 70, temperature: "hot", visitStage: true, needsSiteVisitRow: true },
  { phoneSuffix: "8770461170", minScore: 70, temperature: "hot", visitStage: false, needsSiteVisitRow: false },
];

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const clientId = process.env.SSP_CLIENT_ID?.trim() || "370d4053-be24-4368-8f8b-68d8d9da4b03";
  if (!url || !key) {
    console.error("Missing Supabase env");
    process.exit(1);
  }

  const db = createClient(url, key, { auth: { persistSession: false } });
  let failures = 0;

  for (const exp of EXPECT) {
    const { data: leads } = await db
      .from("leads")
      .select("id, lead_id, name, phone, score, status, stage, created_at, primary_project_name")
      .eq("client_id", clientId)
      .ilike("phone", `%${exp.phoneSuffix}%`)
      .limit(1);

    const lead = leads?.[0];
    if (!lead) {
      console.error(`FAIL: no lead for phone *${exp.phoneSuffix}`);
      failures += 1;
      continue;
    }

    const { data: msgs } = await db
      .from("messages")
      .select("direction, message_body, created_at")
      .eq("lead_id", lead.id)
      .order("created_at", { ascending: true });

    const inbound = (msgs ?? []).filter((m) => /inbound|in/i.test(String(m.direction ?? "")));
    const outbound = (msgs ?? []).filter((m) => !/inbound|in/i.test(String(m.direction ?? "")));
    const scored = scoreLeadFromMessages(inbound, outbound, lead);
    const temp = temperatureFromScore(scored.score);
    const chat = (msgs ?? []).map((m) => ({
      message_body: String(m.message_body ?? ""),
      created_at: m.created_at ?? undefined,
      direction: String(m.direction ?? ""),
      sender_type: /inbound|in/i.test(String(m.direction ?? "")) ? "lead" : "vaani_ai",
    }));
    const schedule = parseAnyVisitScheduleFromChat(chat, String(lead.created_at ?? ""));

    const { data: visits } = await db
      .from("site_visits")
      .select("id, scheduled_at")
      .eq("lead_id", lead.lead_id)
      .limit(1);

    const inVisitStage = leadIsSiteVisitBucket(lead.lead_id, scored.stage, scored.status, new Set());

    console.log(`\n${lead.name} (${lead.phone}) ${lead.lead_id}`);
    console.log(`  messages: score=${scored.score} temp=${temp} stage=${scored.stage}`);
    console.log(`  db:     score=${lead.score} status=${lead.status} stage=${lead.stage}`);
    console.log(`  schedule parsed: ${schedule?.toISOString() ?? "none"}`);
    console.log(`  site_visits row: ${visits?.length ? visits[0].scheduled_at : "MISSING"}`);

    let leadOk = true;
    if (scored.score < exp.minScore) {
      console.error(`  FAIL: score ${scored.score} < ${exp.minScore}`);
      leadOk = false;
    }
    if (exp.temperature === "hot" && temp !== "hot") {
      console.error(`  FAIL: expected hot, got ${temp} (score ${scored.score})`);
      leadOk = false;
    }
    if (exp.needsSiteVisitRow && !visits?.length) {
      console.error(`  FAIL: missing site_visits row`);
      leadOk = false;
    }
    if (!exp.visitStage && inVisitStage) {
      console.error(`  FAIL: should not be in site visit bucket/stage`);
      leadOk = false;
    }
    if (leadOk) console.log("  OK");
    else failures += 1;
  }

  if (failures) {
    console.error(`\n${failures} audit failure(s). Run: npm run backfill:scores`);
    process.exit(1);
  }
  console.log("\nAll audited leads OK.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
