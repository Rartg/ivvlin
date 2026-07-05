type TemplateParameter = { type?: string; text?: string };
type TemplateComponent = {
  type?: string;
  sub_type?: string;
  parameters?: TemplateParameter[];
};
type JsonRecord = Record<string, unknown>;

function looksLikeOpaqueToken(text: string): boolean {
  const t = text.trim();
  return t.length > 80 && t.includes(".") && /^[A-Za-z0-9._-]+$/.test(t);
}

/**
 * Strips leaked JS `.replace()` backreferences (`$1`, `$2`, ...) from stored message bodies.
 * SSP/Vaani text never legitimately contains a `$` followed by digits (prices are ₹/Rs/lakh/crore
 * only), so any `$\d+` here is always leakage — including when glued directly onto a word with no
 * boundary, e.g. "milenge$1" — and is safe to remove unconditionally. Kept in sync with
 * stripLeakedReplacementPlaceholders in scripts/parse-enhanced-reply-minimal.js.
 */
function cleanRenderedMessageText(text: string): string {
  return String(text ?? "")
    .replace(/\$\d+/g, "")
    .replace(/(^|\s)(\d+\))\s+\2(?=\s|$)/g, "$1$2")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function stripJsonFence(raw: string): string {
  const t = String(raw ?? "").trim();
  const trailing = t.match(/^([\s\S]*?)\s*```(?:json)?\s*[{[][\s\S]*?[}\]]\s*```\s*$/i);
  if (trailing?.[1]?.trim()) return trailing[1].trim();
  const fenced = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced?.[1]) return fenced[1].trim();
  if (!t.startsWith("{") && !t.startsWith("[") && /[{[]/.test(t)) {
    const m = t.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
    if (m?.[1]) return m[1].trim();
  }
  return t;
}

/** Turn Interakt/Meta template component JSON into readable chat text. */
export function formatMessageBodyForDisplay(raw: string): string {
  const t = stripJsonFence(String(raw ?? "").trim());
  if (!t.startsWith("[{") && !t.startsWith("{")) return cleanRenderedMessageText(t);

  let parsed: unknown;
  try {
    parsed = JSON.parse(t);
  } catch {
    return cleanRenderedMessageText(t);
  }

  const fromObject = formatProviderPayloadObject(parsed);
  if (fromObject) return cleanRenderedMessageText(fromObject);

  if (!Array.isArray(parsed)) return cleanRenderedMessageText(t);

  const parts: string[] = [];
  for (const comp of parsed as TemplateComponent[]) {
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

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => String(v ?? "").trim()).filter((v) => v && !looksLikeOpaqueToken(v));
}

function formatFollowupTemplate(name: string, params: string[]): string {
  const p = params.map((v) => v.trim());
  switch (name) {
    case "ssp_followup_properties":
      return `Hi ${p[0] || "there"},\n\nHope you are doing well. ${p[1] || ""}\n\nWould you like to schedule a site visit this weekend? Reply YES and we will confirm a slot.\n\n- Vaani, Sarthak Singapore Group`.trim();
    case "ssp_followup_urgent":
      return `Hi ${p[0] || "there"},\n\nQuick update on ${p[1] || "our project"}: ${p[2] || ""}\n\nReply to block a visit slot before units move.\n\n- Vaani`.trim();
    case "ssp_followup_social":
      return `Hi ${p[0] || "there"},\n\nWanted to share a quick success story: ${p[1] || ""}\n\nHappy to arrange a private showing if you are interested.\n\n- Vaani`.trim();
    case "ssp_followup_comparison":
      return `Hi ${p[0] || "there"},\n\n${p[1] || ""}\n\nReply for a site visit or call when ready.\n\n- Vaani, Sarthak Singapore Group`.trim();
    case "ssp_followup_breakup":
      return `Hi ${p[0] || "there"},\n\nNo pressure at all - I understand you may be busy. ${p[1] || ""}\n\nWhenever you are ready to explore ${p[2] || "Indore"}, we are here. Wishing you the best.\n\n- Vaani`.trim();
    default:
      return p.join(" - ");
  }
}

function formatProviderPayloadObject(parsed: unknown): string {
  const obj = asRecord(parsed);
  if (!obj) return "";

  const data = asRecord(obj.data);
  const dataMessage = data && typeof data.message === "string" ? data.message.trim() : "";
  if (dataMessage) return dataMessage;

  const text = asRecord(obj.text);
  const textBody = text && typeof text.body === "string" ? text.body.trim() : "";
  if (textBody) return textBody;

  const template = asRecord(obj.template);
  const templateName = typeof template?.name === "string" ? template.name : "";
  const bodyValues = stringList(template?.bodyValues);
  if (templateName && bodyValues.length) return formatFollowupTemplate(templateName, bodyValues);
  if (bodyValues.length) return bodyValues.join(" - ");

  const params = stringList(obj.params);
  const sessionText = typeof obj.session_text === "string" ? obj.session_text.trim() : "";
  if (sessionText) return sessionText;
  if (params.length === 2) return formatFollowupTemplate("ssp_followup_properties", params);
  if (params.length === 3) return formatFollowupTemplate("ssp_followup_urgent", params);
  if (params.length) return params.join(" - ");

  return "";
}

export function isInteraktTemplateComponentsJson(raw: string): boolean {
  const t = stripJsonFence(String(raw ?? "").trim());
  if (!t.startsWith("[{") && !t.startsWith("{")) return false;
  try {
    const parsed = JSON.parse(t);
    if (Array.isArray(parsed)) return parsed.some((c) => c && typeof c === "object" && "type" in c);
    const obj = asRecord(parsed);
    const template = asRecord(obj?.template);
    return !!template || String(obj?.type || "").toLowerCase() === "template";
  } catch {
    return false;
  }
}

/** Outbound Interakt template echoes — never show in inbox (Vaani/agent rows are canonical). */
export function isInteraktBotEchoRow(row: {
  message_body?: string | null;
  sender_type?: string | null;
  direction?: string | null;
}): boolean {
  const dir = String(row.direction ?? "").toLowerCase();
  if (dir !== "outbound" && dir !== "out") return false;
  const st = String(row.sender_type ?? "").toLowerCase();
  if (st === "interakt_bot" || st === "chatbot" || st === "bot" || st === "automation") return true;
  if (isInteraktTemplateComponentsJson(String(row.message_body ?? ""))) return true;
  return false;
}

/** Hide interakt_bot template echoes when Vaani already logged the same send. */
export function dedupeInteraktTemplateEchoes<T extends { message_body?: string | null; sender_type?: string | null; direction?: string | null; created_at?: string | null }>(
  rows: T[],
): T[] {
  const filtered = rows.filter((row) => !isInteraktBotEchoRow(row));
  const vaaniTimes = filtered
    .filter((r) => String(r.direction).toLowerCase() === "outbound" && String(r.sender_type).toLowerCase() === "vaani_ai")
    .map((r) => new Date(r.created_at || 0).getTime())
    .filter((t) => Number.isFinite(t));

  if (!vaaniTimes.length) return filtered;

  return filtered.filter((row) => {
    if (String(row.sender_type).toLowerCase() !== "interakt_bot") return true;
    if (!isInteraktTemplateComponentsJson(String(row.message_body ?? ""))) return true;
    const t = new Date(row.created_at || 0).getTime();
    if (!Number.isFinite(t)) return true;
    return !vaaniTimes.some((vt) => Math.abs(vt - t) < 90_000);
  });
}

/** Normalize message text for duplicate detection in thread merge + DB inserts. */
export function normalizedThreadBodyForDedupe(raw: string): string {
  return formatMessageBodyForDisplay(raw)
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\+?\d[\d\s-]{7,}\d/g, " ")
    .replace(/[^\w\u0900-\u097F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}
