const LETTER_RE = /\p{L}/u;
const LETTERS_RE = /\p{L}/gu;

/** First Unicode letter in a word (never splits surrogate pairs like `p[0]`). */
function firstLetter(word: string): string {
  const m = word.match(LETTER_RE);
  return m?.[0] ?? "";
}

function digitFallback(text: string): string {
  const digits = text.replace(/\D/g, "");
  if (digits.length >= 2) return digits.slice(0, 2);
  if (digits.length === 1) return digits;
  return "?";
}

/** Avatar initials — deterministic on server and client (no emoji/surrogate fragments). */
export function leadInitials(name: string | null | undefined): string {
  const normalized = (name ?? "").normalize("NFKC").trim();
  if (!normalized) return "?";

  const parts = normalized.split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";

  if (parts.length === 1) {
    const letters = [...parts[0].matchAll(LETTERS_RE)].map((m) => m[0]);
    if (letters.length >= 2) return letters.slice(0, 2).join("").toUpperCase();
    if (letters.length === 1) return letters[0].toUpperCase();
    return digitFallback(parts[0]);
  }

  const first = firstLetter(parts[0]);
  const last = firstLetter(parts[parts.length - 1]);
  if (first && last) return (first + last).toUpperCase();
  if (first) return first.toUpperCase();
  if (last) return last.toUpperCase();
  return digitFallback(normalized);
}
