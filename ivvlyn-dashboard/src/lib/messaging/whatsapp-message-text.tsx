import type { ReactNode } from "react";

/** Match http(s) URLs and common bare domains (Drive, YouTube, etc.). */
const URL_RE =
  /(\bhttps?:\/\/[^\s<>"')\]]+|\bwww\.[^\s<>"')\]]+|\b(?:drive|docs)\.google\.com\/[^\s<>"')\]]+|\byoutu\.be\/[^\s<>"')\]]+)/gi;

function stripTrailingUrlPunctuation(raw: string): { core: string; trailing: string } {
  let core = raw;
  let trailing = "";
  while (/[.,;:!?)}\]]$/.test(core)) {
    trailing = core.slice(-1) + trailing;
    core = core.slice(0, -1);
  }
  return { core, trailing };
}

export type TextPart = { type: "text"; value: string } | { type: "url"; value: string; href: string };

export function splitMessageTextParts(raw: string): TextPart[] {
  const text = String(raw ?? "");
  if (!text) return [{ type: "text", value: "" }];

  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const m = match[0];
    const idx = match.index ?? 0;
    if (idx > last) parts.push({ type: "text", value: text.slice(last, idx) });
    const { core, trailing } = stripTrailingUrlPunctuation(m);
    const href = core.startsWith("http") ? core : `https://${core}`;
    parts.push({ type: "url", value: core, href });
    if (trailing) parts.push({ type: "text", value: trailing });
    last = idx + m.length;
  }
  if (last < text.length) parts.push({ type: "text", value: text.slice(last) });
  return parts.length ? parts : [{ type: "text", value: text }];
}

export function normalizeMessageWhitespace(raw: string): string {
  return String(raw ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\\n/g, "\n")
    .trim();
}

type Props = {
  text: string;
  direction: "inbound" | "outbound";
};

export function WhatsAppMessageText({ text, direction }: Props): ReactNode {
  const normalized = normalizeMessageWhitespace(text);
  const parts = splitMessageTextParts(normalized);
  const linkClass =
    direction === "outbound"
      ? "text-emerald-200 underline decoration-emerald-200/50 underline-offset-2 hover:text-white break-all"
      : "text-violet-300 underline decoration-violet-300/50 underline-offset-2 hover:text-violet-200 break-all";

  return (
    <span className="whitespace-pre-wrap break-words [word-break:break-word]">
      {parts.map((part, i) =>
        part.type === "url" ? (
          <a
            key={`u-${i}`}
            href={part.href}
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
          >
            {part.value}
          </a>
        ) : (
          <span key={`t-${i}`}>{part.value}</span>
        )
      )}
    </span>
  );
}

export type BubbleGroupMeta = {
  isFirst: boolean;
  isLast: boolean;
  isSingle: boolean;
};

export function bubbleGroupMeta<T extends { direction: "inbound" | "outbound" }>(
  messages: T[],
  index: number
): BubbleGroupMeta {
  const cur = messages[index];
  const sameAsPrev = index > 0 && messages[index - 1]?.direction === cur.direction;
  const sameAsNext = index < messages.length - 1 && messages[index + 1]?.direction === cur.direction;
  return {
    isFirst: !sameAsPrev,
    isLast: !sameAsNext,
    isSingle: !sameAsPrev && !sameAsNext,
  };
}

export function bubbleGroupSpacing<T extends { direction: "inbound" | "outbound" }>(
  messages: T[],
  index: number
): string {
  if (index === 0) return "mt-0";
  const cur = messages[index];
  const prev = messages[index - 1];
  return prev.direction === cur.direction ? "mt-[3px]" : "mt-3";
}

export function bubbleShapeClass(direction: "inbound" | "outbound", group: BubbleGroupMeta): string {
  if (group.isSingle) {
    return direction === "outbound"
      ? "rounded-[18px] rounded-br-[4px]"
      : "rounded-[18px] rounded-bl-[4px]";
  }
  if (group.isFirst) {
    return direction === "outbound"
      ? "rounded-[18px] rounded-br-[6px] rounded-b-[6px]"
      : "rounded-[18px] rounded-bl-[6px] rounded-b-[6px]";
  }
  if (group.isLast) {
    return direction === "outbound"
      ? "rounded-[18px] rounded-tr-[6px] rounded-br-[4px] rounded-t-[6px]"
      : "rounded-[18px] rounded-tl-[6px] rounded-bl-[4px] rounded-t-[6px]";
  }
  return direction === "outbound"
    ? "rounded-[6px] rounded-l-[18px] rounded-r-[6px]"
    : "rounded-[6px] rounded-r-[18px] rounded-l-[6px]";
}

export function bubbleBgClass(direction: "inbound" | "outbound"): string {
  return direction === "inbound"
    ? "message-bubble-incoming bg-white/[0.08] ring-1 ring-white/10"
    : "message-bubble-outgoing bg-emerald-500/12 ring-1 ring-emerald-400/20";
}
