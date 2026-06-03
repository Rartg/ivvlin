"use client";

import { useEffect, useState } from "react";
import { formatWhatsAppMessageTime } from "@/lib/format/whatsapp-message-time";

type Props = {
  at: string;
  className?: string;
  /** @deprecated WhatsApp format never uses "ago" suffix */
  addSuffix?: boolean;
};

/** Message/list time — WhatsApp-style; client-only to avoid hydration drift. */
export default function RelativeTime({ at, className }: Props) {
  const [label, setLabel] = useState<string | null>(null);

  useEffect(() => {
    function refresh() {
      setLabel(formatWhatsAppMessageTime(at));
    }
    refresh();
    const id = window.setInterval(refresh, 60_000);
    return () => window.clearInterval(id);
  }, [at]);

  return (
    <span className={className} suppressHydrationWarning>
      {label ?? "…"}
    </span>
  );
}
