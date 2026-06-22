/** SSP CTWA ad prefill lines — one per active Meta Click-to-WhatsApp campaign. */

export type CtwaPrefillEntry = {
  project: string;
  slug: string;
  prefill: string;
};

export const SSP_CTWA_PREFILLS: CtwaPrefillEntry[] = [
  {
    project: "One Street",
    slug: "onestreet",
    prefill: "Interested in One Street, send me details #onestreet",
  },
  {
    project: "The Grand Virasat",
    slug: "grandvirasat",
    prefill: "Interested in The Grand Virasat, send me details #grandvirasat",
  },
  {
    project: "Marina",
    slug: "marina",
    prefill: "Interested in Marina, send me details #marina",
  },
  {
    project: "Miracle",
    slug: "miracle",
    prefill: "Interested in Miracle, send me details #miracle",
  },
  {
    project: "Luxuria",
    slug: "luxuria",
    prefill: "Interested in Luxuria, send me details #luxuria",
  },
  {
    project: "Riyasat Mahal",
    slug: "riyasatmahal",
    prefill: "Interested in Riyasat Mahal, send me details #Riyasat Mahal",
  },
  {
    project: "Maharaja",
    slug: "maharaja",
    prefill: "Interested in Maharaja, send me details #Maharaja",
  },
  {
    project: "Oracle city",
    slug: "oraclecity",
    prefill: "Interested in Oracle city, send me details #Oracle city",
  },
];

/** Normalize for CTWA prefill compare (Hi / Hii / hi all equivalent). */
export function normalizeCtwaMessage(text: string): string {
  return String(text ?? "")
    .toLowerCase()
    .replace(/\bhii+\b/g, "hi")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?,]+$/g, "");
}

export function ctwaPrefillTemplate(entry: CtwaPrefillEntry): string {
  return entry.prefill;
}

function hashSlugsFromMessage(normalized: string): string[] {
  const out: string[] = [];
  const re = /#([a-z0-9][a-z0-9 _-]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(normalized))) {
    out.push(String(m[1]).toLowerCase().replace(/[^a-z0-9]/g, ""));
  }
  return out;
}

function ctwaSlugMatchesMessage(normalized: string, slug: string): boolean {
  if (!slug) return false;
  const s = slug.toLowerCase();
  if (normalized.includes(`#${s}`) || normalized.endsWith(s)) return true;
  const normSlug = s.replace(/[^a-z0-9]/g, "");
  return hashSlugsFromMessage(normalized).includes(normSlug);
}

export function matchCtwaPrefill(
  message: string,
  entries: CtwaPrefillEntry[] = SSP_CTWA_PREFILLS,
): CtwaPrefillEntry | null {
  const normalized = normalizeCtwaMessage(message);
  if (!normalized) return null;

  for (const entry of entries) {
    const template = normalizeCtwaMessage(ctwaPrefillTemplate(entry));
    if (normalized === template) return entry;
    if (ctwaSlugMatchesMessage(normalized, entry.slug)) return entry;
    if (normalized.includes("interested in")) {
      const proj = normalizeCtwaMessage(entry.project);
      if (proj && normalized.includes(proj)) return entry;
    }
  }

  if (/^(hi|hello|hey|namaste)\b/.test(normalized) && normalized.length <= 80) {
    for (const entry of entries) {
      const proj = normalizeCtwaMessage(entry.project);
      const slug = entry.slug.toLowerCase();
      if (proj && normalized.includes(proj)) return entry;
      if (slug && (normalized.includes(slug) || ctwaSlugMatchesMessage(normalized, entry.slug))) {
        return entry;
      }
    }
  }

  return null;
}
