#!/usr/bin/env node
/**
 * Create or update Supabase Auth for the Sarthak Singapore Group (SSP) client portal.
 *
 * Usage (from ivvlyn-dashboard):
 *   SSP_LOGIN_PASSWORD='your-password' node scripts/seed-ssp-client-login.mjs
 *
 * Optional env:
 *   SSP_LOGIN_EMAIL=info@sarthaksingapore.com   (default)
 *   SSP_LOGIN_PASSWORD=...                      (required)
 *   SSP_LEGACY_EMAIL=ssp@gmail.com              (migrate from old login)
 *   SSP_CLIENT_ID=<uuid>
 *
 * Requires: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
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
const email = (process.env.SSP_LOGIN_EMAIL || "info@sarthaksingapore.com").trim().toLowerCase();
const password = process.env.SSP_LOGIN_PASSWORD?.trim();
const legacyEmail = (process.env.SSP_LEGACY_EMAIL || "ssp@gmail.com").trim().toLowerCase();

if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}
if (!password) {
  console.error("Set SSP_LOGIN_PASSWORD in the environment (not stored in repo).");
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function resolveClientId() {
  const fromEnv = process.env.SSP_CLIENT_ID?.trim();
  if (fromEnv) return fromEnv;

  const { data: rows, error } = await admin
    .from("clients")
    .select("id, business_name")
    .ilike("business_name", "%Sarthak%Singapore%")
    .limit(5);

  if (error) {
    console.error("clients lookup:", error.message);
    return null;
  }
  if (!rows?.length) {
    console.error("No client matching business_name ilike '%Sarthak%Singapore%'. Set SSP_CLIENT_ID in .env.local");
    return null;
  }
  if (rows.length > 1) {
    console.warn("Multiple SSP client matches; using first:", rows.map((r) => `${r.business_name} (${r.id})`).join(", "));
  }
  return rows[0].id;
}

async function findAuthUser(targetEmail, fallbackEmail) {
  const { data: listed, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) {
    console.error("listUsers:", error.message);
    return null;
  }
  const users = listed?.users ?? [];
  return (
    users.find((u) => u.email?.toLowerCase() === targetEmail) ||
    users.find((u) => u.email?.toLowerCase() === fallbackEmail) ||
    null
  );
}

async function main() {
  const clientId = await resolveClientId();
  if (!clientId) process.exit(1);

  const found = await findAuthUser(email, legacyEmail);

  let userId;
  if (found) {
    userId = found.id;
    const { error: updErr } = await admin.auth.admin.updateUserById(userId, {
      email,
      password,
      email_confirm: true,
    });
    if (updErr) {
      console.error("updateUser:", updErr.message);
      process.exit(1);
    }
    console.log(
      found.email?.toLowerCase() === email
        ? "Updated password for:"
        : `Migrated ${found.email} → ${email} and updated password.`,
    );
  } else {
    const { data: created, error: cErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { tenant: "ssp" },
    });
    if (cErr || !created?.user) {
      console.error("createUser:", cErr?.message ?? "no user");
      process.exit(1);
    }
    userId = created.user.id;
    console.log("Created user:", email);
  }

  const { error: pErr } = await admin.from("profiles").upsert(
    {
      id: userId,
      email,
      role: "client",
      client_id: clientId,
      full_name: "Sarthak Singapore Group",
    },
    { onConflict: "id" },
  );

  if (pErr) {
    console.error("profiles upsert:", pErr.message);
    process.exit(1);
  }

  console.log("Linked profile -> clients.id:", clientId);
  console.log("Login:", email, "| Portal:", "/login/ssp");
}

main();
