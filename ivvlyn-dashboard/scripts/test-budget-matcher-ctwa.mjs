#!/usr/bin/env node
/** Mirrors Budget Matcher v7 CTWA slug resolution. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const deploy = readFileSync(join(ROOT, "deploy-natural-vaani-reply.py"), "utf8");
assert.ok(deploy.includes("budget matcher ctwa video v7 router-slug-priority"));
assert.ok(deploy.includes("riyasatmahal: 'the-grand-riyasat'"));
assert.ok(deploy.includes("CTWA_ROUTER_SLUG_MAP"));
assert.ok(deploy.includes("!isCtwaLead"));

const interakt = readFileSync(join(ROOT, "patch_interakt_integration.py"), "utf8");
assert.ok(interakt.includes("ctwa_project_slug: routed.ctwa_project_slug"));

const welcome = readFileSync(join(ROOT, "patch_welcome_first_touch.py"), "utf8");
assert.ok(welcome.includes("CTWA AD CLICK"));

console.log("OK budget-matcher-ctwa");
