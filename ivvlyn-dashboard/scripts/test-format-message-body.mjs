import assert from "node:assert/strict";

function looksLikeOpaqueToken(text) {
  const t = text.trim();
  return t.length > 80 && t.includes(".") && /^[A-Za-z0-9._-]+$/.test(t);
}

function formatMessageBodyForDisplay(raw) {
  const t = String(raw ?? "").trim();
  if (!t.startsWith("[{")) return t;
  let parsed;
  try {
    parsed = JSON.parse(t);
  } catch {
    return t;
  }
  if (!Array.isArray(parsed)) return t;
  const parts = [];
  for (const comp of parsed) {
    if (comp.type === "body" && Array.isArray(comp.parameters)) {
      const texts = comp.parameters
        .filter((p) => p?.type === "text" && p.text)
        .map((p) => String(p.text).trim())
        .filter((text) => text && !looksLikeOpaqueToken(text));
      if (texts.length) parts.push(texts.join(" — "));
    }
    if (comp.type === "button" && comp.sub_type === "url") {
      parts.push("[More Info]");
    }
  }
  return parts.length ? parts.join("\n") : t;
}

const sample = JSON.stringify([
  {
    type: "body",
    parameters: [
      { type: "text", text: "Anish" },
      { type: "text", text: "We have premium options in Indore matching your interest." },
    ],
  },
  {
    type: "button",
    sub_type: "url",
    parameters: [{ type: "text", text: "eyJhbGciOiJIUzI1NiJ9.payload.signature" }],
  },
]);

const out = formatMessageBodyForDisplay(sample);
assert.ok(out.includes("Anish"));
assert.ok(out.includes("premium options"));
assert.ok(out.includes("[More Info]"));
assert.ok(!out.includes("eyJ"));
console.log("OK format-message-body");
