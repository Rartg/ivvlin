/** Shared inbound message text normalization (buttons, whitespace). */

export function parseButtonTitle(raw: string): string {
  const t = raw.trim();
  if (!t.startsWith("{")) return t;
  try {
    const j = JSON.parse(t) as {
      button_reply?: { title?: string };
      interactive?: { button_reply?: { title?: string } };
    };
    return j.button_reply?.title || j.interactive?.button_reply?.title || t;
  } catch {
    return t;
  }
}

export function normButtonText(raw: string): string {
  return parseButtonTitle(raw).toLowerCase().replace(/\s+/g, " ").trim();
}
