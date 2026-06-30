import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(root, "parse-enhanced-reply-minimal.js"), "utf8");
const fnBlock = src.slice(
  src.indexOf("function numberProjectOptions"),
  src.indexOf("function polishWhatsAppLayout"),
);
const { numberProjectOptions, structureWhatsAppProse } = new Function(
  `${fnBlock}return { numberProjectOptions, structureWhatsAppProse };`,
)();

const sample =
  "Got it, Harshit! 😊 For commercials, aapke paas two strong options hain — *Singapore One Street* (showrooms, shops, offices at LIG Square) ya *Singapore Miracle* (mixed-use with ground-floor shops aur offices in Navlakha). Aap showroom, shop, ya office — kaunsa dekhna chahenge?";

const out = structureWhatsAppProse(sample);
assert.ok(out.includes("Got it, Harshit!"), "keeps opener");
assert.ok(out.includes("\n\n"), "has paragraph breaks");
assert.ok(/1\)\s*\*Singapore One Street\*/.test(out), "numbers first project");
assert.ok(/2\)\s*\*Singapore Miracle\*/.test(out), "numbers second project");
assert.ok(out.trim().endsWith("?"), "keeps question");
assert.ok(out.split("\n").length >= 5, "multiple lines: " + out.split("\n").length);
console.log("--- structured ---\n" + out + "\n--- end ---");
console.log("OK whatsapp-structure");
