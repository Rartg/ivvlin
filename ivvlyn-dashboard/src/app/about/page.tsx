import type { Metadata } from "next";
import MarketingHtmlPage from "@/components/marketing/MarketingHtmlPage";
import { createMarketingMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = createMarketingMetadata({
  title: "About — AI Automation Agency India",
  description:
    "Ivvlin is an AI automation agency from India building AI employees for businesses. Meet the team behind Vaani — the AI sales employee for real estate.",
  path: "/about",
  keywords: ["Ivvlin AI agency Bhopal"],
});

export default function AboutPage() {
  return <MarketingHtmlPage page="about" />;
}
