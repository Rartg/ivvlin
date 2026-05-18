import type { Metadata } from "next";
import Script from "next/script";
import MarketingHtmlPage from "@/components/marketing/MarketingHtmlPage";
import { homeJsonLd } from "@/lib/marketing/json-ld";
import { createMarketingMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = createMarketingMetadata({
  title: "AI Sales Automation for Real Estate India",
  description:
    "India's first AI sales employee for real estate. Vaani responds to every lead in 60 seconds — 24/7, no holidays. More site visits. More deals. Built by Ivvlin.",
  path: "/",
  keywords: [
    "AI automation agency India",
    "AI employees for business India",
    "WhatsApp automation India",
    "real estate lead automation India",
    "Vaani AI sales employee",
    "AI chatbot alternative real estate",
    "WhatsApp CRM real estate India",
    "real estate lead management AI",
    "AI startup India",
    "lead conversion automation",
  ],
  twitterDescription:
    "India's first AI sales employee for real estate. Vaani responds to every lead in 60 seconds — 24/7, no holidays.",
});

export default function Home() {
  return (
    <>
      <Script id="home-jsonld" type="application/ld+json" strategy="beforeInteractive">
        {JSON.stringify(homeJsonLd)}
      </Script>
      <MarketingHtmlPage page="home" />
    </>
  );
}
