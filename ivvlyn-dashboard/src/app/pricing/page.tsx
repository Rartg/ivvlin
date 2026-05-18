import type { Metadata } from "next";
import MarketingHtmlPage from "@/components/marketing/MarketingHtmlPage";
import { createMarketingMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = createMarketingMetadata({
  title: "Pricing — Vaani AI Sales Employee",
  description:
    "Vaani AI sales employee pricing for real estate businesses in India. Flexible plans based on lead volume. Setup by Ivvlin team. Live in 7 days.",
  path: "/pricing",
  keywords: ["AI automation pricing India", "WhatsApp bot pricing"],
});

export default function PricingPage() {
  return <MarketingHtmlPage page="pricing" />;
}
