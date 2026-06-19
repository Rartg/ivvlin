#!/usr/bin/env tsx
import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { hasFirmVisitScheduleInThread } from "../src/lib/leads/visit-signals";
import { scoreLeadFromMessages } from "../src/lib/leads/score-from-messages";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = resolve(root, ".env.local");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const i = line.indexOf("=");
    if (i < 1) continue;
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
}

const leadId = process.argv[2] || "L-419166";
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

async function main() {
  const { data: lead } = await db.from("leads").select("id,stage,score").eq("lead_id", leadId).single();
  const { data: msgs } = await db
    .from("messages")
    .select("direction,message_body,created_at")
    .eq("lead_id", lead!.id)
    .order("created_at");
  const chat = (msgs ?? []).map((m) => ({
    ...m,
    sender_type: m.direction === "inbound" ? "lead" : "vaani_ai",
  }));
  console.log("firm thread:", hasFirmVisitScheduleInThread(chat));
  const inbound = chat.filter((m) => m.direction === "inbound");
  const outbound = chat.filter((m) => m.direction !== "inbound");
  console.log("scored:", scoreLeadFromMessages(inbound, outbound, lead!));
}

main();
