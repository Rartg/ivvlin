#!/usr/bin/env node
/**
 * Run full Vaani regression suite (JS + Python).
 * Usage: node scripts/run-vaani-all-tests.mjs
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));

const jsSuites = [
  "test-vaani-inbound-guards.mjs",
  "test-vaani-reply-brevity.mjs",
  "test-vaani-broker-media.mjs",
  "test-vaani-no-price.mjs",
  "test-vaani-new-projects.mjs",
  "test-vaani-project-scenarios.mjs",
  "test-salesperson-project-match.mjs",
  "test-outbound-burst-guard.mjs",
];

const pySuites = [
  "test-ctwa-project-resolve.py",
  "test-meta-lead-ingest.py",
  "test-meta-lead-perfect.py",
  "test-ssp-project-assets-meta.py",
];

let failed = 0;

console.log("╔══════════════════════════════════════╗");
console.log("║   Vaani full regression test suite   ║");
console.log("╚══════════════════════════════════════╝\n");

for (const f of jsSuites) {
  console.log(`── ${f} ──`);
  const r = spawnSync("node", [join(root, f)], { stdio: "inherit", cwd: root });
  if (r.status !== 0) failed++;
  console.log("");
}

for (const f of pySuites) {
  console.log(`── ${f} ──`);
  const r = spawnSync("python3", [join(root, f)], { stdio: "inherit", cwd: root });
  if (r.status !== 0) failed++;
  console.log("");
}

if (failed) {
  console.error(`FAILED: ${failed} suite(s)`);
  process.exit(1);
}
console.log("ALL VAANI TESTS PASSED ✓");
