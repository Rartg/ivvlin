#!/usr/bin/env node
/**
 * CTWA budget matcher + assets: Maharaja, Oracle, all 8 prefills — no Marina is_primary fallback.
 * Run: node scripts/test-ctwa-assets-budget.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { matchCtwaBudget } = require("./ctwa-budget-match.js");
const ctwaMatch = require("./ctwa-prefill-match.js");
const cfg = JSON.parse(readFileSync(join(ROOT, "ctwa-prefill-config.json"), "utf8"));

const MARINA_BROCHURE = "1ktab6kgQSJqD2nFhlKThlQB6p-j7m5YN";
const MARINA_VIDEO = "vuPRnuMkPfw";

const EXPECTED = {
  onestreet: { slug: "singapore-one-street", brochure: "1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW", video: "NKRHTXwnvC0" },
  grandvirasat: { slug: "the-grand-virasat", brochure: "121pY5WL62w4yphKQXbSDdYYi6Aib1m-U", video: "SlyFH5_Ywa8" },
  marina: { slug: "singapore-marina", brochure: MARINA_BROCHURE, video: MARINA_VIDEO },
  miracle: { slug: "singapore-miracle", brochure: "194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh", video: "-6t81PuwAYw" },
  luxuria: { slug: "luxuria", brochure: "", video: "" },
  riyasatmahal: { slug: "the-grand-riyasat", brochure: "10V0nb7mi9mnvGTpxEMPl3rkB1d-NQzUI", video: "NQK_E1APFAI" },
  maharaja: { slug: "king-estate-maharaja", brochure: "1SRzOvboNKWzffp4hXt4gwPgC8s3nYqRJ", video: "" },
  oraclecity: { slug: "oracle-city", brochure: "1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM", video: "HVzU7ZxuI4M" },
};

const projectList = [
  {
    name: "singapore-marina",
    display_name: "Singapore Marina",
    is_primary: true,
    brochure_url: `https://drive.google.com/file/d/${MARINA_BROCHURE}/view`,
    video_url: `https://youtu.be/${MARINA_VIDEO}`,
  },
  {
    name: "king-estate-maharaja",
    display_name: "King Estate Maharaja",
    is_primary: false,
    brochure_url: "https://drive.google.com/file/d/1SRzOvboNKWzffp4hXt4gwPgC8s3nYqRJ/view",
    video_url: "",
  },
  {
    name: "oracle-city",
    display_name: "Singapore Oracle City",
    is_primary: false,
    brochure_url: "https://drive.google.com/file/d/1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM/view",
    video_url: "https://youtu.be/HVzU7ZxuI4M",
  },
  {
    name: "the-grand-riyasat",
    display_name: "The Grand Riyasat",
    is_primary: false,
    brochure_url: "https://drive.google.com/file/d/10V0nb7mi9mnvGTpxEMPl3rkB1d-NQzUI/view",
    video_url: "https://youtu.be/NQK_E1APFAI",
  },
  {
    name: "luxuria",
    display_name: "Luxuria",
    is_primary: false,
    brochure_url: "",
    video_url: "",
  },
];

const failures = [];

for (const entry of cfg) {
  const exp = EXPECTED[entry.slug];
  if (!exp) {
    failures.push(`missing expected for ${entry.slug}`);
    continue;
  }
  if (!ctwaMatch.matchCtwaPrefill(entry.prefill, cfg)) {
    failures.push(`gate no match: ${entry.prefill}`);
  }

  for (const label of ["fresh CTWA", "stale CRM Marina", "slug only"]) {
    const lead = {
      message: entry.prefill,
      source: "ctwa_whatsapp",
      ctwa_matched: true,
      ctwa_project_slug: entry.slug,
      ad_project: entry.project,
    };
    if (label === "stale CRM Marina") {
      lead.primary_project_name = "Singapore Marina";
      lead.property_interest = "Singapore Marina";
    }
    if (label === "slug only") {
      delete lead.ad_project;
    }

    const r = matchCtwaBudget(lead, projectList);
    const slug = r.primary_project?.name || "";
    const brochure = r.primary_brochure_url || "";
    const video = r.primary_video_url || "";

    if (slug !== exp.slug) failures.push(`${entry.project} [${label}]: slug=${slug}`);
    if (exp.brochure && !brochure.includes(exp.brochure)) {
      failures.push(`${entry.project} [${label}]: bad brochure ${brochure}`);
    }
    if (exp.video && !video.includes(exp.video)) {
      failures.push(`${entry.project} [${label}]: bad video ${video}`);
    }
    if (!exp.video && video.includes(MARINA_VIDEO)) {
      failures.push(`${entry.project} [${label}]: unexpected video ${video}`);
    }
    if (entry.slug !== "marina" && brochure.includes(MARINA_BROCHURE)) {
      failures.push(`${entry.project} [${label}]: Marina brochure fallback`);
    }
    if (entry.slug !== "marina" && video.includes(MARINA_VIDEO)) {
      failures.push(`${entry.project} [${label}]: Marina video fallback`);
    }
  }
}

const resolveSrc = readFileSync(join(ROOT, "ctwa_project_resolve.js"), "utf8");
const forwardSrc = readFileSync(join(ROOT, "zoho_webhook_forward.js"), "utf8");
const zohoSandbox = {};
await import("node:vm").then((vm) =>
  vm.runInNewContext(`${resolveSrc}\n${forwardSrc}`, zohoSandbox),
);

for (const [msg, wantDisplay] of [
  ["Interested in Maharaja, send me details #Maharaja", "Maharaja"],
  ["Interested in Oracle city, send me details #Oracle city", "Oracle City"],
  ["Interested in Riyasat Mahal, send me details #Riyasat Mahal", "Riyasat Mahal"],
]) {
  const got = zohoSandbox.resolveCtwaProjectDisplay({ message: msg, text: msg });
  if (got !== wantDisplay) failures.push(`zoho resolve ${msg} => ${got}`);
  const built = zohoSandbox.buildInteraktBody(
    { message: msg, name: "Test", phone: "919999999999" },
    { source: "ctwa_whatsapp", defaultProject: got },
  );
  if (built.project !== wantDisplay) failures.push(`zoho build ${built.project}`);
  if (built.bodyObj.data.customer.traits.project !== wantDisplay) {
    failures.push(`zoho traits ${wantDisplay}`);
  }
}

const intro = readFileSync(join(ROOT, "patch_intro_video_interakt.py"), "utf8");
assert.ok(intro.includes("ctwa-no-wrong-video-fallback"));

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`OK ctwa-assets-budget (${cfg.length} prefills × 3 scenarios + Zoho)`);
