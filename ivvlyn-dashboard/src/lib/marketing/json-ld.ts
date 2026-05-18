export const homeJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://ivvlin.com/#organization",
      name: "Ivvlin",
      url: "https://ivvlin.com",
      logo: {
        "@type": "ImageObject",
        url: "https://ivvlin.com/assets/ivvlyn-logo.png",
      },
      contactPoint: {
        "@type": "ContactPoint",
        email: "founder@ivvlin.com",
        contactType: "customer support",
      },
      sameAs: [],
    },
    {
      "@type": "WebSite",
      "@id": "https://ivvlin.com/#website",
      url: "https://ivvlin.com",
      name: "Ivvlin",
      publisher: { "@id": "https://ivvlin.com/#organization" },
      potentialAction: {
        "@type": "SearchAction",
        target: "https://ivvlin.com/?s={search_term_string}",
        "query-input": "required name=search_term_string",
      },
    },
    {
      "@type": "SoftwareApplication",
      name: "Vaani by Ivvlin",
      applicationCategory: "BusinessApplication",
      operatingSystem: "WhatsApp, Web",
      description:
        "AI sales employee for real estate. Responds to leads in 60 seconds, speaks Hindi & Hinglish, qualifies and scores leads, books site visits, and follows up for 14 days.",
      offers: {
        "@type": "Offer",
        url: "https://ivvlin.com/pricing",
      },
      provider: { "@id": "https://ivvlin.com/#organization" },
    },
  ],
};

export const agentsFaqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "Do I need to do anything to set this up?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "No. Ivvlin handles the entire setup. You don't need any technical knowledge. We connect Vaani to your WhatsApp, website, and property portals. Usually takes 5-7 days. Then she's live.",
      },
    },
    {
      "@type": "Question",
      name: "Will it sound like a bot to my leads?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "No. Vaani is powered by advanced AI that writes like a real person. She uses the lead's name, references what they asked, and replies naturally. Most leads don't know they're talking to AI unless you tell them.",
      },
    },
    {
      "@type": "Question",
      name: "What happens when a lead wants to speak to a real person?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Vaani detects when a lead is ready for a human and immediately notifies your sales team with a full summary of the conversation. The handover is smooth — your team picks up right where Vaani left off.",
      },
    },
    {
      "@type": "Question",
      name: "Which property portals does it work with?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "MagicBricks, 99acres, Housing.com, NoBroker, Facebook & Instagram Lead Ads, and your own website.",
      },
    },
    {
      "@type": "Question",
      name: "What language does Vaani speak?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Hindi, Hinglish (mix of Hindi and English), and English. She automatically detects which language the lead uses and replies in the same way. No setup needed.",
      },
    },
    {
      "@type": "Question",
      name: "How long is the follow-up period?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "14 days. Vaani sends 6 messages across different channels over 14 days. If the lead replies at any point, she responds immediately and the sequence adjusts.",
      },
    },
    {
      "@type": "Question",
      name: "What does the morning briefing look like?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "A WhatsApp message your team gets at 9 AM every day showing: hot leads to call, today's site visits, leads who replied overnight, and new leads since yesterday.",
      },
    },
    {
      "@type": "Question",
      name: "What if I already have a CRM?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "We can connect to most CRMs. If you don't have one, Vaani comes with a simple built-in lead tracker that your team can access anytime.",
      },
    },
  ],
};
