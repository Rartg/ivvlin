import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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

const singleProjectRepeated = structureWhatsAppProse(
  "Bilkul! The Grand Virasat Kanadiya side mein hai. Aap The Grand Virasat dekh kar decide kar sakte ho.",
);
assert.doesNotMatch(singleProjectRepeated, /\d+\)\s+\*?The Grand Virasat/i, "does not number repeated same project");

const helperEscapedJson = execFileSync(
  "python3",
  [
    "-c",
    [
      "import importlib.util,json,pathlib,re",
      `p=pathlib.Path(${JSON.stringify(join(root, "vaani_voice_js.py"))})`,
      "s=importlib.util.spec_from_file_location('v', p)",
      "m=importlib.util.module_from_spec(s)",
      "s.loader.exec_module(m)",
      "print(json.dumps(re.sub(r'\\$(\\d)', r'$$\\1', m.VAANI_VOICE_HELPERS_JS)))",
    ].join(";"),
  ],
  { encoding: "utf8" },
);
const helperEscaped = JSON.parse(helperEscapedJson);
const helperFns = new Function(`${helperEscaped}; return { structureWhatsAppProse };`)();
const deployedOut = helperFns.structureWhatsAppProse(
  "Bahut acha! So you're interested in 1) Singapore Marina - 3 BHK aur 4 BHK luxury apartments near Bombay Hospital. Aap kab site visit ke liye free hain - weekday ya weekend better rahega? 2) Singapore Marina Vijay Nagar, Indore Hamare specialist Pooja Joshi site par milenge.",
);
assert.doesNotMatch(deployedOut, /\$\d+/, "escaped helper must not leak replacement placeholders");
assert.doesNotMatch(deployedOut, /(^|\s)(\d+\))\s+\2\s+/, "escaped helper must not duplicate option numbers");
console.log("--- structured ---\n" + out + "\n--- end ---");
console.log("OK whatsapp-structure");
