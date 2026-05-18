import type { Metadata } from "next";
import Script from "next/script";
import MarketingHtmlPage from "@/components/marketing/MarketingHtmlPage";
import { agentsFaqJsonLd } from "@/lib/marketing/json-ld";
import { createMarketingMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = createMarketingMetadata({
  title: "Vaani — AI Sales Employee for Real Estate",
  description:
    "Vaani is IVVLIN's AI sales employee for real estate. She responds to every lead in under 60 seconds, speaks Hindi & Hinglish, scores leads 0–100, books site visits, and follows up for 14 days — 24/7, no holidays.",
  path: "/agents",
  keywords: [
    "AI real estate agent India",
    "WhatsApp lead automation",
    "real estate chatbot India",
  ],
});

export default function AgentsPage() {
  return (
    <>
      <Script id="agents-faq-jsonld" type="application/ld+json" strategy="beforeInteractive">
        {JSON.stringify(agentsFaqJsonLd)}
      </Script>
      <MarketingHtmlPage page="agents" />
    </>
  );
}
