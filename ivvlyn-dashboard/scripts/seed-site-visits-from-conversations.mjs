#!/usr/bin/env node
/**
 * Inserts site_visits rows from real Supabase conversations (distinct leads).
 * Spreads scheduled_at across multiple days so the visits UI and dashboards look alive.
 *
 * Usage (from ivvlyn-dashboard):
 *   node scripts/seed-site-visits-from-conversations.mjs
 *   node scripts/seed-site-visits-from-conversations.mjs --client=<uuid>
 *   SEED_SITE_VISITS_CLIENT_ID=<uuid> node scripts/seed-site-visits-from-conversations.mjs
 *   node scripts/seed-site-visits-from-conversations.mjs --limit=50
 *
 * Requires: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * Tenant: pass --client= or SEED_SITE_VISITS_CLIENT_ID. If omitted, uses client_id from
 * the most recent conversation (does not use generic CLIENT_ID from .env — that often
 * points at a different workspace with no inbox rows).
 *
 * Removes previous demo rows for this client where project_name starts with "[Demo] Chat visit".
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
  const raw = readFileSync(p, "utf8");
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i === -1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[k]) process.env[k] = v;
  }
}

loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

function parseArgs() {
  const defaultLimit = 60;
  let limit = defaultLimit;
  let clientArg = null;
  for (const a of process.argv.slice(2)) {
    if (a.startsWith("--limit=")) limit = Math.min(200, Math.max(1, Number(a.slice(8)) || defaultLimit));
    if (a.startsWith("--client=")) clientArg = a.slice(9).trim() || null;
  }
  return { limit, clientArg };
}

function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const DEMO_PREFIX = "[Demo] Chat visit";

async function resolveClientId(explicitFromArg, fromEnvOverride) {
  if (explicitFromArg) return explicitFromArg;
  if (fromEnvOverride) return fromEnvOverride;

  const { data: convRows, error } = await admin
    .from("conversations")
    .select("client_id")
    .not("lead_id", "is", null)
    .order("timestamp", { ascending: false })
    .limit(1);

  if (error) {
    console.error("conversations lookup:", error.message);
    return null;
  }
  const conv = convRows?.[0];
  if (conv?.client_id) return conv.client_id;

  const { data: leadPick } = await admin.from("leads").select("client_id").not("client_id", "is", null).limit(1);
  const fromLead = leadPick?.[0]?.client_id;
  if (fromLead) {
    console.warn("No conversations with lead_id; using client_id from a lead row. Pass --client=<uuid> to override.");
    return fromLead;
  }

  console.error("No conversations or leads; pass --client=<clients.id>.");
  return null;
}

async function main() {
  const { limit, clientArg } = parseArgs();
  const envTenant = process.env.SEED_SITE_VISITS_CLIENT_ID?.trim() || "";
  const clientId = await resolveClientId(clientArg || null, envTenant || null);
  if (!clientId) process.exit(1);

  const { data: clientRow, error: clientErr } = await admin
    .from("clients")
    .select("salesperson_phone, business_name")
    .eq("id", clientId)
    .maybeSingle();
  if (clientErr) {
    console.error("clients:", clientErr.message);
    process.exit(1);
  }
  const salespersonPhone = String(clientRow?.salesperson_phone ?? "")
    .replace(/\D/g, "")
    .slice(0, 15);
  const sp = salespersonPhone || "0000000000";

  const { error: delErr } = await admin
    .from("site_visits")
    .delete()
    .eq("client_id", clientId)
    .like("project_name", `${DEMO_PREFIX}%`);
  if (delErr) console.warn("cleanup demo rows:", delErr.message);

  let { data: convos, error: convErr } = await admin
    .from("conversations")
    .select("lead_id, timestamp, channel")
    .eq("client_id", clientId)
    .not("lead_id", "is", null)
    .order("timestamp", { ascending: false })
    .limit(4000);

  if (convErr) {
    console.error("conversations:", convErr.message);
    process.exit(1);
  }

  /** n8n-only stacks may have `messages` but no `conversations` rows */
  if (!(convos ?? []).length) {
    const { data: lidRows } = await admin.from("leads").select("id").eq("client_id", clientId).limit(800);
    const uuidList = (lidRows ?? []).map((r) => r.id).filter(Boolean);
    const virtual = [];
    const chunk = 120;
    for (let i = 0; i < uuidList.length; i += chunk) {
      const sl = uuidList.slice(i, i + chunk);
      if (!sl.length) break;
      const { data: msgs, error: mErr } = await admin
        .from("messages")
        .select("lead_id, created_at, channel")
        .in("lead_id", sl)
        .order("created_at", { ascending: false })
        .limit(400);
      if (mErr) {
        console.warn("messages fallback:", mErr.message);
        break;
      }
      for (const m of msgs ?? []) {
        virtual.push({
          lead_id: m.lead_id,
          timestamp: m.created_at,
          channel: m.channel,
        });
      }
    }
    virtual.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
    convos = virtual.slice(0, 4000);
    if (virtual.length) console.log(`Using ${virtual.length} message rows (no conversations for this tenant).`);
  }

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const rawLeadKeys = [...new Set((convos ?? []).map((c) => String(c.lead_id).trim()).filter(Boolean))];
  const uuidKeys = rawLeadKeys.filter((k) => UUID_RE.test(k));
  const textKeys = rawLeadKeys.filter((k) => !UUID_RE.test(k));

  /** Map conversation `lead_id` value → `leads.lead_id` (fallback `leads.id`) for dashboard join */
  const canonicalLeadId = new Map();
  async function loadLeadsIn(field, values) {
    const chunk = 100;
    for (let i = 0; i < values.length; i += chunk) {
      const slice = values.slice(i, i + chunk);
      if (!slice.length) continue;
      const { data, error } = await admin.from("leads").select("id, lead_id").eq("client_id", clientId).in(field, slice);
      if (error) {
        console.error("leads lookup:", error.message);
        process.exit(1);
      }
      for (const r of data ?? []) {
        const rowLead = r.lead_id ? String(r.lead_id).trim() : "";
        const rowId = r.id ? String(r.id).trim() : "";
        const canonical = rowLead || rowId;
        if (!canonical) continue;
        if (rowLead) canonicalLeadId.set(rowLead, canonical);
        if (rowId) canonicalLeadId.set(rowId, canonical);
      }
    }
  }
  await loadLeadsIn("id", uuidKeys);
  await loadLeadsIn("lead_id", textKeys);

  /** @type {Map<string, { last: string, channel: string | null }>} */
  const byLead = new Map();
  for (const row of convos ?? []) {
    const raw = String(row.lead_id).trim();
    if (!raw) continue;
    /** Prefer CRM `leads.lead_id`; else keep convo key so rows still appear */
    const lid = canonicalLeadId.get(raw) ?? raw;
    const ts = row.timestamp || new Date().toISOString();
    const prev = byLead.get(lid);
    if (!prev || new Date(ts) > new Date(prev.last)) {
      byLead.set(lid, { last: ts, channel: row.channel ?? null });
    }
  }

  const leadsSorted = [...byLead.entries()].sort((a, b) => new Date(b[1].last) - new Date(a[1].last)).slice(0, limit);

  const now = new Date();
  const today0 = startOfDay(now);

  const rows = [];
  for (let i = 0; i < leadsSorted.length; i++) {
    const [leadId, meta] = leadsSorted[i];
    const h = hashStr(leadId + String(i));
    /** Spread across ~14 days centered around recent activity */
    const last = new Date(meta.last);
    const anchor = startOfDay(last);
    const dayOff = -6 + (h % 13);
    const baseDay = addDays(anchor, dayOff);
    const clamped =
      baseDay.getTime() < addDays(today0, -10).getTime()
        ? addDays(today0, -5 + (h % 10))
        : baseDay.getTime() > addDays(today0, 21).getTime()
          ? addDays(today0, 3 + (h % 7))
          : baseDay;

    const hour = 10 + (h % 7);
    const minute = (h % 4) * 15;
    const scheduledAt = new Date(clamped);
    scheduledAt.setHours(hour, minute, 0, 0);

    const ch = (meta.channel || "whatsapp").toLowerCase();
    const projectBit = ch.includes("instagram") || ch === "ig" ? "Instagram lead" : "WhatsApp lead";

    const isPast = scheduledAt.getTime() < now.getTime();
    const status = isPast ? "completed" : "confirmed";
    const completedAt = isPast ? new Date(scheduledAt.getTime() + 45 * 60 * 1000).toISOString() : null;

    rows.push({
      client_id: clientId,
      lead_id: leadId,
      project_name: `${DEMO_PREFIX} · ${projectBit}`,
      scheduled_at: scheduledAt.toISOString(),
      status,
      salesperson_phone: sp,
      evening_reminder_sent: false,
      morning_reminder_sent: false,
      no_show_message_sent: false,
      maps_link: null,
      completed_at: completedAt,
      lead_rating: isPast ? 4 + (h % 2) : null,
      reschedule_count: 0,
    });
  }

  if (!rows.length) {
    const n = (convos ?? []).length;
    if (!n) console.log(`No conversations for client ${clientId}. Use --client=<uuid> of the tenant that has inbox rows, or add chats first.`);
    else console.log(`${n} conversation rows for ${clientId} but none produced visits (check lead_id / timestamp).`);
    process.exit(0);
  }

  const { error: insErr } = await admin.from("site_visits").insert(rows);
  if (insErr) {
    console.error("insert site_visits:", insErr.message, insErr);
    process.exit(1);
  }

  console.log(
    `Inserted ${rows.length} demo site_visits for client ${clientId} (${clientRow?.business_name ?? "—"}).`,
  );
  console.log(`  Upcoming: ${rows.filter((r) => r.status === "confirmed").length}, past: ${rows.filter((r) => r.status === "completed").length}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
