#!/usr/bin/env node
/**
 * Live audit for Sarthak Singapore Group tenant — no mock data.
 * Usage: node scripts/audit-ssp-client.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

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
const SSP_ID = process.env.SSP_CLIENT_ID?.trim() || "370d4053-be24-4368-8f8b-68d8d9da4b03";

if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false } });

function issue(level, msg) {
  return { level, msg };
}

const issues = [];

async function main() {
  const { data: client, error: cErr } = await db
    .from("clients")
    .select("id, business_name, status, lead_credit_limit, whatsapp_phone_id, salesperson_phone")
    .eq("id", SSP_ID)
    .maybeSingle();

  if (cErr || !client) {
    console.error("Client not found:", cErr?.message ?? SSP_ID);
    process.exit(1);
  }

  console.log("=== SSP Live Audit ===");
  console.log("Client:", client.business_name, `(${client.id})`);
  console.log("Status:", client.status);
  console.log("Lead credit limit:", client.lead_credit_limit);
  console.log("WhatsApp phone id:", client.whatsapp_phone_id ? "set" : "MISSING");
  console.log("Salesperson phone:", client.salesperson_phone || "—");

  if (client.lead_credit_limit === 500) issues.push(issue("warn", "lead_credit_limit still 500 (should be 200)"));
  if (!client.whatsapp_phone_id) issues.push(issue("error", "whatsapp_phone_id not configured"));

  const { data: profile } = await db
    .from("profiles")
    .select("email, client_id")
    .eq("client_id", SSP_ID)
    .eq("role", "client");
  if (!profile?.length) issues.push(issue("error", "No client login profile linked"));
  else console.log("Client logins:", profile.map((p) => p.email).join(", "));

  const counts = await Promise.all([
    db.from("leads").select("id", { count: "exact", head: true }).eq("client_id", SSP_ID),
    db.from("messages").select("id", { count: "exact", head: true }).in(
      "lead_id",
      (
        await db.from("leads").select("id").eq("client_id", SSP_ID)
      ).data?.map((r) => r.id) ?? [],
    ),
    db.from("site_visits").select("id", { count: "exact", head: true }).eq("client_id", SSP_ID),
    db.from("conversations").select("id", { count: "exact", head: true }).eq("client_id", SSP_ID),
    db.from("projects").select("name, is_active").eq("client_id", SSP_ID).eq("is_active", true),
  ]);

  const [leads, messages, visits, conversations, projects] = counts;
  console.log("\nCounts:");
  console.log("  Leads:", leads.count ?? 0);
  console.log("  Messages:", messages.count ?? 0);
  console.log("  Site visits:", visits.count ?? 0);
  console.log("  Conversations (legacy):", conversations.count ?? 0);
  console.log("  Active projects:", projects.data?.length ?? 0, projects.data?.map((p) => p.name).join(", "));

  if ((messages.count ?? 0) > 0 && (conversations.count ?? 0) === 0) {
    console.log("  Note: inbox uses messages table (expected for Vaani/n8n).");
  }

  if (projects.data?.some((p) => p.name === "oracle-city")) {
    issues.push(issue("warn", "oracle-city project still active (replaced by luxuria in CTWA)"));
  }

  const { data: badVisits } = await db
    .from("site_visits")
    .select("id, lead_id, project_name")
    .eq("client_id", SSP_ID)
    .or("project_name.is.null,project_name.eq.");

  if (badVisits?.length) {
    issues.push(issue("warn", `${badVisits.length} site visit(s) missing project_name`));
  }

  const { data: demoLeads } = await db
    .from("leads")
    .select("lead_id, name, phone")
    .eq("client_id", SSP_ID)
    .or("phone.eq.919999999999,name.ilike.%demo%");

  if (demoLeads?.length) {
    issues.push(issue("info", `Demo/test leads present: ${demoLeads.map((l) => l.lead_id).join(", ")}`));
  }

  console.log("\n=== Issues ===");
  if (!issues.length) console.log("No issues found.");
  else for (const i of issues) console.log(`[${i.level}] ${i.msg}`);

  process.exit(issues.some((i) => i.level === "error") ? 1 : 0);
}

main();
