type TemplateParameter = { type?: string; text?: string };
type TemplateComponent = {
  type?: string;
  sub_type?: string;
  parameters?: TemplateParameter[];
};

function looksLikeOpaqueToken(text: string): boolean {
  const t = text.trim();
  return t.length > 80 && t.includes(".") && /^[A-Za-z0-9._-]+$/.test(t);
}

/** Turn Interakt/Meta template component JSON into readable chat text. */
export function formatMessageBodyForDisplay(raw: string): string {
  const t = String(raw ?? "").trim();
  if (!t.startsWith("[{")) return t;

  let parsed: unknown;
  try {
    parsed = JSON.parse(t);
  } catch {
    return t;
  }
  if (!Array.isArray(parsed)) return t;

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

  return parts.length ? parts.join("\n") : t;
}

export function isInteraktTemplateComponentsJson(raw: string): boolean {
  const t = String(raw ?? "").trim();
  if (!t.startsWith("[{")) return false;
  try {
    const parsed = JSON.parse(t);
    return Array.isArray(parsed) && parsed.some((c) => c && typeof c === "object" && "type" in c);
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
