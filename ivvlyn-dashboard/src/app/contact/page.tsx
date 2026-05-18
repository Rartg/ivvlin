import type { Metadata } from "next";
import MarketingHtmlPage from "@/components/marketing/MarketingHtmlPage";
import { createMarketingMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = createMarketingMetadata({
  title: "Contact — Book a Demo",
  description:
    "Book a free 20-minute demo of Vaani, Ivvlin's AI sales employee for real estate. See it live with your actual leads. No commitment required.",
  path: "/contact",
  keywords: ["book AI automation demo", "WhatsApp lead automation consultation"],
});

export default function ContactPage() {
  return <MarketingHtmlPage page="contact" />;
}
