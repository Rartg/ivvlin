export const MEDIA_PREFIX = "[[media]]";

export type MediaKind = "image" | "audio" | "video";

export function encodeMediaMessage(payload: { mediaType: MediaKind; url: string; name: string }): string {
  return `${MEDIA_PREFIX}${JSON.stringify(payload)}`;
}

export function synthesizeInboundMediaText(type: string, caption?: string | null): string {
  const t = type.toLowerCase();
  const cap = typeof caption === "string" ? caption.trim() : "";
  if (!cap) return `[${t}]`;
  return `[${t}] ${cap}`;
}
