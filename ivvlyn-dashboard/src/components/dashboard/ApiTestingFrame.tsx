"use client";

import { useEffect } from "react";

const OPEN_MSG = "vaani:open-whatsapp";

type OpenPayload = {
  url: string;
  waMeUrl?: string;
  apiUrl?: string;
};

export function ApiTestingFrame({
  demoWaNumber,
  cacheVersion,
}: {
  demoWaNumber: string;
  cacheVersion: string;
}) {
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { type?: string; payload?: OpenPayload } | null;
      if (!data || data.type !== OPEN_MSG || !data.payload?.url) return;

      const url = String(data.payload.url);
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (!opened) {
        window.location.assign(url);
      }
    }

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const src = `/demo-capture/index.html?v=${encodeURIComponent(cacheVersion)}&wa=${encodeURIComponent(demoWaNumber)}`;

  return (
    <iframe
      title="Lead Capture Demo"
      src={src}
      className="h-[calc(100vh-220px)] min-h-[760px] w-full border-0"
      allow="clipboard-write"
    />
  );
}
