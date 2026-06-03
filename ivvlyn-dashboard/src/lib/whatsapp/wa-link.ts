/** Strip digits only; remove invisible Unicode (e.g. U+200E) that breaks wa.me on mobile. */
export function normalizeWhatsAppPhone(raw: string): string {
  const cleaned = String(raw ?? "")
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\u00A0]/g, "")
    .replace(/\D/g, "");

  if (!cleaned) return "";

  const indiaMobile = cleaned.match(/([6-9]\d{9})$/);
  if (indiaMobile) return `91${indiaMobile[1]}`;

  if (cleaned.length === 10 && /^[6-9]/.test(cleaned)) return `91${cleaned}`;
  if (cleaned.length === 11 && cleaned.startsWith("0")) {
    const rest = cleaned.slice(1);
    if (/^[6-9]\d{9}$/.test(rest)) return `91${rest}`;
  }
  if (cleaned.length === 12 && /^91[6-9]\d{9}$/.test(cleaned)) return cleaned;

  return cleaned;
}

export function isValidWhatsAppPhone(digits: string): boolean {
  return /^91[6-9]\d{9}$/.test(digits);
}

/** wa.me — best compatibility on mobile; api.whatsapp.com as alternate. */
export function buildWhatsAppMeUrl(phoneRaw: string, message: string): string | null {
  const phone = normalizeWhatsAppPhone(phoneRaw);
  if (!isValidWhatsAppPhone(phone)) return null;

  const text = String(message ?? "").trim();
  const base = `https://wa.me/${phone}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

export function buildWhatsAppApiUrl(phoneRaw: string, message: string): string | null {
  const phone = normalizeWhatsAppPhone(phoneRaw);
  if (!isValidWhatsAppPhone(phone)) return null;

  const text = String(message ?? "").trim();
  const params = new URLSearchParams({ phone });
  if (text) params.set("text", text);
  return `https://api.whatsapp.com/send?${params.toString()}`;
}

/** Primary link for UI (wa.me). */
export function buildWhatsAppClickUrl(phoneRaw: string, message: string): string | null {
  return buildWhatsAppMeUrl(phoneRaw, message);
}
