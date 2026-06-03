#!/usr/bin/env node
/**
 * Admin login for Ivvlin platform dashboard.
 *
 * Usage:
 *   node scripts/seed-admin-login.mjs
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
const email = process.env.ADMIN_SEED_EMAIL?.trim() || "admin@ivvlin.com";
const password = process.env.ADMIN_SEED_PASSWORD?.trim() || "test@123";

if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function main() {
  const { data: existing } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const found = existing?.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase());

  let userId;
  if (found) {
    userId = found.id;
    const { error: updErr } = await admin.auth.admin.updateUserById(userId, {
      password,
      email_confirm: true,
    });
    if (updErr) {
      console.error("updateUser:", updErr.message);
      process.exit(1);
    }
    console.log("Updated password for existing admin:", email);
  } else {
    const { data: created, error: cErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { role: "admin" },
    });
    if (cErr || !created?.user) {
      console.error("createUser:", cErr?.message ?? "no user");
      process.exit(1);
    }
    userId = created.user.id;
    console.log("Created admin user:", email);
  }

  const { error: pErr } = await admin.from("profiles").upsert(
    {
      id: userId,
      email,
      role: "admin",
      client_id: null,
      full_name: "Ivvlin Admin",
    },
    { onConflict: "id" },
  );

  if (pErr) {
    console.error("profiles upsert:", pErr.message);
    process.exit(1);
  }

  console.log("");
  console.log("Admin dashboard login");
  console.log("  URL:", "http://localhost:3000/login");
  console.log("  Email:", email);
  console.log("  Password:", password);
  console.log("  After login → /admin");
}

main();
