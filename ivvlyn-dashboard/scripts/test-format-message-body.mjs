import assert from "node:assert/strict";

function looksLikeOpaqueToken(text) {
  const t = text.trim();
  return t.length > 80 && t.includes(".") && /^[A-Za-z0-9._-]+$/.test(t);
}

function cleanRenderedMessageText(text) {
  return String(text ?? "")
    .replace(/(^|\n)[ \t]*\$\d+[ \t]*(?=\n|$)/g, "$1")
    .replace(/(^|[\s)\]}.,!?])\$\d+(?=$|[\s.,!?])/g, "$1")
    .replace(/([?!.,])\$\d+(?=$|[\s.,!?])/g, "$1")
    .replace(/^\s*\$\d+\s+/, "")
    .replace(/\s+\$\d+\s*$/, "")
    .replace(/(^|\s)(\d+\))\s+\2\s+/g, "$1$2 ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function formatMessageBodyForDisplay(raw) {
  const t = String(raw ?? "").trim();
  if (!t.startsWith("[{") && !t.startsWith("{")) return cleanRenderedMessageText(t);
  let parsed;
  try {
    parsed = JSON.parse(t);
  } catch {
    return cleanRenderedMessageText(t);
  }
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const dataMessage = typeof parsed.data?.message === "string" ? parsed.data.message.trim() : "";
    if (dataMessage) return cleanRenderedMessageText(dataMessage);
    const textBody = typeof parsed.text?.body === "string" ? parsed.text.body.trim() : "";
    if (textBody) return cleanRenderedMessageText(textBody);
    const bodyValues = Array.isArray(parsed.template?.bodyValues)
      ? parsed.template.bodyValues.map((v) => String(v ?? "").trim()).filter(Boolean)
      : [];
    if (bodyValues.length) return cleanRenderedMessageText(bodyValues.join(" - "));
  }
  if (!Array.isArray(parsed)) return cleanRenderedMessageText(t);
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
  return cleanRenderedMessageText(parts.length ? parts.join("\n") : t);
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

const interaktText = JSON.stringify({
  countryCode: "+91",
  phoneNumber: "9179444188",
  type: "Text",
  data: { message: "Hi Anish, site visit slot confirm kar doon?" },
});
assert.equal(formatMessageBodyForDisplay(interaktText), "Hi Anish, site visit slot confirm kar doon?");

const interaktTemplate = JSON.stringify({
  type: "Template",
  template: {
    name: "ssp_followup_properties",
    bodyValues: ["Anish", "We have premium options matching your interest."],
  },
});
assert.equal(
  formatMessageBodyForDisplay(interaktTemplate),
  "Anish - We have premium options matching your interest.",
);

const leaked = `Bahut acha!
So you're interested in 1) 1) Singapore Marina.
Aap kab site visit ke liye free hain - weekday ya weekend better rahega?$1
$2 2) 2) Singapore Marina
Vijay Nagar, Indore`;
const cleaned = formatMessageBodyForDisplay(leaked);
assert.doesNotMatch(cleaned, /\$\d+/);
assert.doesNotMatch(cleaned, /(^|\s)(\d+\))\s+\2\s+/);
assert.match(cleaned, /better rahega\?/);
console.log("OK format-message-body");
