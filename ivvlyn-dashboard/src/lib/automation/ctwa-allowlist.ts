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

export function matchCtwaPrefill(
  message: string,
  entries: CtwaPrefillEntry[] = SSP_CTWA_PREFILLS,
): CtwaPrefillEntry | null {
  const normalized = normalizeCtwaMessage(message);
  if (!normalized) return null;

  for (const entry of entries) {
    const template = normalizeCtwaMessage(ctwaPrefillTemplate(entry));
    if (normalized === template) return entry;
  }

  for (const entry of entries) {
    const slug = entry.slug.toLowerCase();
    if (slug && (normalized.includes(`#${slug}`) || normalized.endsWith(slug))) {
      return entry;
    }
  }

  if (normalized.includes("interested in")) {
    for (const entry of entries) {
      const proj = normalizeCtwaMessage(entry.project);
      if (proj && normalized.includes(proj)) return entry;
    }
  }

  // Short opener after ad click (Hi / Hii / Hello) before full prefill — still CTWA cohort
  if (/^(hi|hello|hey|namaste)\b/.test(normalized) && normalized.length <= 80) {
    for (const entry of entries) {
      const proj = normalizeCtwaMessage(entry.project);
      const slug = entry.slug.toLowerCase();
      if (proj && normalized.includes(proj)) return entry;
      if (slug && normalized.includes(slug)) return entry;
    }
  }

  return null;
}
