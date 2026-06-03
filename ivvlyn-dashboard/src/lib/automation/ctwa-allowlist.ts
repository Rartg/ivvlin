/** SSP CTWA ad prefill lines — one per active Meta Click-to-WhatsApp campaign. */

export type CtwaPrefillEntry = {
  project: string;
  slug: string;
};

export const SSP_CTWA_PREFILLS: CtwaPrefillEntry[] = [
  { project: "Singapore Marina", slug: "singapore-marina" },
  { project: "Singapore Miracle", slug: "singapore-miracle" },
  { project: "Singapore One Street", slug: "singapore-one-street" },
  { project: "Singapore Oracle City", slug: "oracle-city" },
  { project: "The Grand Virasat", slug: "the-grand-virasat" },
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

export function ctwaPrefillTemplate(project: string): string {
  return `Hi, I am interested in ${project}. Please share brochure and site visit details.`;
}

export function matchCtwaPrefill(
  message: string,
  entries: CtwaPrefillEntry[] = SSP_CTWA_PREFILLS,
): CtwaPrefillEntry | null {
  const normalized = normalizeCtwaMessage(message);
  if (!normalized) return null;

  for (const entry of entries) {
    const template = normalizeCtwaMessage(ctwaPrefillTemplate(entry.project));
    if (normalized === template) return entry;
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
      if (proj && normalized.includes(proj)) return entry;
    }
  }

  return null;
}
