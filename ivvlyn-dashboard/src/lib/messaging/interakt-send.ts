const INTERAKT_SEND_URL = "https://api.interakt.ai/v1/public/message/";

function normalizeInteraktPhone(toDigits: string, countryCode = "+91"): {
  countryCode: string;
  phoneNumber: string;
} {
  let digits = toDigits.replace(/\D/g, "");
  if (digits.length === 10) digits = `91${digits}`;
  let cc = countryCode.trim();
  if (!cc.startsWith("+")) cc = `+${cc.replace(/\D/g, "")}`;
  const ccDigits = cc.replace(/\D/g, "");
  let local = digits;
  if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length);
  return { countryCode: cc, phoneNumber: local };
}

export function interaktMessagingEnabled(): boolean {
  const key = String(process.env.INTERAKT_API_KEY ?? "").trim();
  if (!key) return false;
  const prov = String(process.env.MESSAGING_PROVIDER ?? "auto").toLowerCase();
  if (prov === "meta") return false;
  if (prov === "interakt") return true;
  return true;
}

export async function sendInteraktText(args: {
  apiKey: string;
  toDigits: string;
  body: string;
  countryCode?: string;
}): Promise<{ ok: true; messageId: string } | { ok: false; error: string }> {
  const key = args.apiKey.trim().replace(/[\r\n\t ]+/g, "");
  if (!key) return { ok: false, error: "INTERAKT_API_KEY missing" };

  const msg = String(args.body ?? "").trim();
  if (!msg) return { ok: false, error: "Empty message body" };

  const { countryCode, phoneNumber } = normalizeInteraktPhone(
    args.toDigits,
    args.countryCode ?? process.env.INTERAKT_COUNTRY_CODE ?? "+91",
  );
  if (!phoneNumber) return { ok: false, error: "Invalid recipient phone" };

  const res = await fetch(INTERAKT_SEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      countryCode,
      phoneNumber,
      type: "Text",
      data: { message: msg.substring(0, 4096) },
    }),
  });

  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err =
      typeof json.message === "string"
        ? json.message
        : typeof json.error === "string"
          ? json.error
          : res.statusText;
    return { ok: false, error: err || "Interakt API error" };
  }

  const result = json.result as Record<string, unknown> | undefined;
  const data = json.data as Record<string, unknown> | undefined;
  const mid = String(
    result?.message_id ?? result?.id ?? data?.message_id ?? data?.id ?? json.id ?? "",
  ).trim();
  return { ok: true, messageId: mid || `interakt:${Date.now()}` };
}
