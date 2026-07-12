/**
 * n8n "Parse Enhanced Reply" — pass Claude output through; only extract text + WhatsApp routing fields.
 * Persona and tone come from clients.system_prompt (no overrides here).
 * Strips model "thinking" blocks and leading planner monologue if it leaks into a text block.
 */
function stripLeadingPlannerMonologue(s) {
  s = String(s || "").trim();
  if (!s.includes("\n\n")) return s;
  const parts = s.split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return s;
  const first = parts[0];
  const looksInternal =
    /^the customer\b/i.test(first) ||
    /^since they\b/i.test(first) ||
    /^i need to\b/i.test(first) ||
    /^they('ve)?\s(has|have)\b/i.test(first) ||
    /\b(my only real goal|forward momentum|qualifying question|internal monologue)\b/i.test(first) ||
    /\b(site visit|booking)\b.*\b(that'?s my|my goal|i should)\b/i.test(first);
  if (looksInternal) return parts.slice(1).join("\n\n").trim();
  return s;
}

/** When CRM says we are past first touch but the model still opens with the full Vaani pitch, drop it (incl. single-paragraph WhatsApp replies). */
function looksLikeVaaniIntroOpen(t) {
  if (!/^(hi|hey|hello|hii|namaste)\b/i.test(t)) return false;
  const head = t.slice(0, 720);
  if (/\b(main\s+vaani|i\s*am\s*vaani|i['\u2019]m\s*vaani)\b/i.test(head)) return true;
  if (/\bsarthak\s+singapore\b/i.test(head)) return true;
  if (/\b18th\s+avenue\b|\bpadmanabh\b|\bbawadiya\b|\bgated\s+community\b/i.test(head)) return true;
  return false;
}

/** Meta/WhatsApp prefilled handoff after Lead Form — not a typed customer question. */
function isMetaFormEchoMessage(messageBody, lead) {
  const s = String(messageBody || "").trim();
  if (!s) return false;

  if (/\bfilled\s+(?:in|out)\s+your\s+form\b/i.test(s)) return true;
  if (/\bi\s+submitted (?:the |your )?form\b/i.test(s)) return true;
  if (/^hello!?\s+i\s+filled\b/i.test(s) && /\bform\b/i.test(s)) return true;

  const hasNameField = /\bfull name\s*:/i.test(s);
  const hasFormQuestion =
    /\bare you looking for\b/i.test(s) ||
    /\bemail\s*:/i.test(s) ||
    /\bphone(?:\s*number)?\s*:/i.test(s);
  if (hasNameField && hasFormQuestion) return true;

  const src = String(lead?.primary_source || lead?.source || "").toLowerCase();
  if (/\bwould like to know more about your business\b/i.test(s)) {
    return src.includes("meta_lead_form") || hasNameField;
  }
  if (src.includes("meta_lead_form") && hasNameField && s.length > 60) return true;

  return false;
}

function isRealCustomerFollowUp(messageBody) {
  const s = String(messageBody || "").trim();
  if (!s) return false;
  if (isMetaFormEchoMessage(s, {})) return false;
  return /\b(price|pricing|cost|rate|bhk|sq\s*ft|sqft|plot|shop|visit|call|brochure|budget|location)\b/i.test(s);
}

function welcomeAlreadySentInThread(threadNorm) {
  const recent = extractRecentAssistantBodies(threadNorm, 4).join("\n").toLowerCase();
  if (!recent) return false;
  if (/\b(main vaani|sarthak singapore)\b/.test(recent)) return true;
  if (/yeh lo brochure|drive\.google\.com|youtu\.be|welcome to sarthak/.test(recent)) return true;
  if (/ssp ke active projects|ssg ke active projects|kaunsa project|form receive ho gaya/.test(recent)) return true;
  return false;
}

function shouldSuppressMetaFormEchoAfterWelcome(lead, threadNorm, threadMsgCount) {
  const inbound = lead?.message_body || lead?.message || "";
  if (!isMetaFormEchoMessage(inbound, lead)) return false;
  if (isRealCustomerFollowUp(inbound)) return false;
  return welcomeAlreadySentInThread(threadNorm);
}

function shouldOverrideWithMetaFormEchoReply(lead, threadNorm, threadMsgCount) {
  const inbound = lead?.message_body || lead?.message || "";
  if (!isMetaFormEchoMessage(inbound, lead)) return false;
  if (isRealCustomerFollowUp(inbound)) return false;
  if (shouldSuppressMetaFormEchoAfterWelcome(lead, threadNorm, threadMsgCount)) return false;

  const src = String(lead?.primary_source || lead?.source || "").toLowerCase();
  if (threadSaysOngoingConversation(threadNorm, threadMsgCount) && !welcomeAlreadySentInThread(threadNorm)) return true;
  if (/(^|\n)(Vaani|Team)\s*:/m.test(String(threadNorm || "")) && !welcomeAlreadySentInThread(threadNorm)) return true;
  if (String(lead?.stage || "new").toLowerCase() !== "new" && !welcomeAlreadySentInThread(threadNorm)) return true;
  if (src.includes("meta_lead_form") && !welcomeAlreadySentInThread(threadNorm)) return true;
  return false;
}

function buildMetaFormEchoShortReply(lead) {
  const who = toDisplayName(lead?.name) || "there";
  const proj = String(
    lead?.primary_project_name || lead?.property_interest || lead?.ad_project || "",
  ).trim();
  if (proj) {
    return `${who}, form receive ho gaya! ${proj} ke liye brochure, layout, ya site visit — kya pehle jaanna chahenge?`;
  }
  return `${who}, form mil gaya — shop, office, plot ya flat mein se kya dekh rahe hain?`;
}

function wantsCallBack(inbound) {
  const s = String(inbound || "").trim();
  if (!s) return false;
  if (wantsCallingTime(s)) return true;
  return /^\s*call\s*$/i.test(s) || /\b(call me|please call|callback|call back|mujhe call)\b/i.test(s);
}

function wantsCallingTime(inbound) {
  const s = String(inbound || "").trim();
  if (!s) return false;
  return (
    /\b(calling\s*time|call\s*time|call\s*timing|preferred\s*time|convenient\s*time)\b/i.test(s) ||
    /\b(kab\s*call|call\s*kab|time\s*pe\s*call|call\s*kar(?:o|na|enge)?\s*(?:kab|time)?)\b/i.test(s) ||
    /^(calling\s*time|call\s*time)$/i.test(s)
  );
}

function buildCallingTimeReply(lead) {
  const who = toDisplayName(lead?.name) || "aap";
  const name = String(lead?.primary_salesperson_name || "").trim();
  const phone = formatSpPhone(lead?.primary_salesperson_phone || "");
  const proj = String(lead?.primary_project_name || "project").trim();
  if (!name || !phone) {
    return `Bilkul ${who}! 😊 Apna convenient calling time batayein — main team ko inform kar deti hoon.`;
  }
  return (
    `Bilkul ${who}! 😊\n\n` +
    `${proj} ke liye hamare specialist *${name}* aapko call karenge.\n` +
    `📞 ${phone}\n\n` +
    `Aap chahein to abhi bhi call kar sakte hain, ya apna convenient time batayein (jaise kal 11 baje).`
  );
}

function wantsSalespersonContact(inbound) {
  const s = String(inbound || "").trim();
  if (!s || wantsLocation(s)) return false;
  const low = s.toLowerCase();
  if (
    /\b(salesperson|sales\s*person|specialist|agent|executive|representative)\b/.test(low) &&
    /\b(phone|number|no\.|contact|call|mobile|whatsapp)\b/.test(low)
  ) {
    return true;
  }
  if (/\b(phone\s*no|contact\s*number|number\s*bhej|no\s*bhej|ka\s*number|ki\s*no)\b/.test(low)) {
    return /\b(sales|specialist|person|sp|agent|executive|salesperson)\b/.test(low);
  }
  return (
    /\bsend\s+me\b/.test(low) &&
    /\b(phone|number|no\.)\b/.test(low) &&
    /\b(sales|specialist|person|sp|salesperson)\b/.test(low)
  );
}

function wantsSalespersonIdentity(inbound) {
  const s = String(inbound || "").trim();
  if (!s || wantsLocation(s)) return false;
  const low = s.toLowerCase();
  return (
    (/\b(who|kaun|kon)\b/.test(low) ||
      /\b(tell|batao|bataiye|batana|share|send)\b/.test(low) ||
      /\b(name|naam)\b/.test(low)) &&
    /\b(sales\s*person|salesperson|specialist|agent|executive|representative|advisor|sales)\b/.test(low) &&
    /\b(name|naam|kaun|kon|who|details?)\b/.test(low)
  );
}

function buildSalespersonContactReply(lead) {
  const who = toDisplayName(lead?.name) || "aap";
  const slug = inferProjectSlugFromHayFull(
    String(lead?.primary_project_name || lead?.property_interest || lead?.ad_project || ""),
  );
  const enriched = slug ? applyProjectAssetsToLead(lead, slug) : lead || {};
  const name = String(enriched?.primary_salesperson_name || "").trim();
  const phone = formatSpPhone(enriched?.primary_salesperson_phone || "");
  const proj = String(enriched?.primary_project_name || "project").trim();
  if (!name || !phone) {
    return `Hi ${who}! Specialist details jald share karti hoon — ek pal.`;
  }
  return (
    `${proj} ke salesperson/specialist *${name}* hain.\n` +
    `📞 ${phone}\n\n` +
    `Woh aapko site visit, availability aur unit options properly guide kar denge.`
  );
}

function enforceSalespersonContactRequest(text, lead) {
  const inbound = parseInboundDisplay(lead?.message_body || lead?.message || "");
  if (!wantsSalespersonContact(inbound) && !wantsSalespersonIdentity(inbound)) return String(text || "").trim();
  return buildSalespersonContactReply(lead);
}

function stripRepeatedHiOpener(text, lead, threadNorm, threadMsgCount) {
  let t = String(text || "").trim();
  if (!t) return t;
  if (!shouldApplyIntroStrip(lead, threadNorm, threadMsgCount)) return t;
  const hasPriorVaani =
    /(^|\n)(Vaani|Team)\s*:/m.test(String(threadNorm || "")) ||
    extractRecentAssistantBodies(threadNorm, 1).length > 0;
  if (!hasPriorVaani) return t;
  const first = toDisplayName(lead?.name);
  if (first) {
    const esc = first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t
      .replace(new RegExp(`^(?:hi|hey|hello|hii|namaste),?\\s+${esc}[!,.\\s]*(?:😊\\s*)?`, "i"), "")
      .trim();
  }
  return t.replace(/^(?:hi|hey|hello|hii|namaste)[!,.]?\s*(?:😊\s*)?/i, "").trim();
}

function enforceCallIntentReply(text, lead) {
  const inbound = String(lead?.message_body || lead?.message || "").trim();
  if (!wantsCallBack(inbound)) return String(text || "").trim();
  const name = String(lead?.primary_salesperson_name || "").trim();
  const phone = formatSpPhone(lead?.primary_salesperson_phone || "");
  if (!name || !phone) return String(text || "").trim();
  const tail = String(lead?.primary_salesperson_phone || "").replace(/\D/g, "").slice(-10);
  let t = String(text || "").trim();
  const hasName = new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(t);
  const hasPhone = tail && t.replace(/\D/g, "").includes(tail);
  if (hasName && hasPhone) return stripRepeatedHiOpener(t, lead, "", 99);
  return `Bilkul!\nHamare specialist *${name}* aapko call karenge.\n📞 ${phone}\n\nAap chahein to abhi bhi inhe call kar sakte hain.`;
}

function isSoftAcknowledgment(messageBody) {
  const s = String(messageBody || "").trim();
  if (!s) return true;
  const low = s
    .toLowerCase()
    .replace(/[!.,?]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (/^(ok|okay|thanks|thank you|thnx|thx|sure|fine|got it|noted|theek|thik hai|accha|achha|haan|haa|ha|ji|hmm|hm)$/.test(low)) {
    return true;
  }
  if (/^(main|mein)\s+dekh\s+let[ai]\s+hu$/.test(low)) return true;
  if (/^(main|mein)\s+soch(?:ta|ti)\s+hu$/.test(low)) return true;
  if (/^(baad mein|kal|phir)\s+(?:baat|dekhenge|batana)/.test(low)) return true;
  if (s.length <= 28 && /^(ok|thanks|thik)[\s,]/.test(low) && /dekh|soch|baad/.test(low)) return true;
  return false;
}

function isDeferralAck(messageBody) {
  const s = String(messageBody || "").trim();
  if (!s) return false;
  const low = s.toLowerCase().replace(/[!.,?]/g, "").replace(/\s+/g, " ").trim();
  if (/^(main|mein)\s+dekh\s+let[ai]\s+hu$/.test(low)) return true;
  if (/^(main|mein)\s+soch(?:ta|ti)\s+hu$/.test(low)) return true;
  if (/^(baad mein|kal|phir)\s+(?:baat|dekhenge|batana)/.test(low)) return true;
  if (s.length <= 28 && /^(ok|thanks|thik)[\s,]/.test(low) && /dekh|soch|baad/.test(low)) return true;
  return false;
}

function parseInboundDisplay(raw) {
  const s = String(raw || "").trim();
  if (!s.startsWith("{")) return s;
  try {
    const j = JSON.parse(s);
    return j.button_reply?.title || j.list_reply?.title || j.interactive?.button_reply?.title || s;
  } catch (e) {
    return s;
  }
}

function isExplicitCustomerRequest(inbound) {
  const t = String(inbound || "").toLowerCase();
  if (!t) return false;
  return (
    /\b(brochure|broucer|broucher|brochur|pdf|pamphlet)\b/.test(t) ||
    /\b(map|location|address|kahan|kidhar|mujhe map)\b/.test(t) ||
    /\b(details|detail|chahiye|bhej|dijiye|batao|bataiye|saari)\b/.test(t) ||
    /\b(one\s*street|lig|mahalaxmi|commercial)\b/.test(t) ||
    (/\b(maam|meri bat|pehle)\b/.test(t) && /\b(bat|details|project|lig)\b/.test(t))
  );
}

function isAffirmativeToRecentAsk(threadNorm, inbound) {
  const low = String(inbound || "").toLowerCase().replace(/[!.,?]/g, "").trim();
  if (!/^(haa|haan|ha|ji|yes|yeah|yep|ok|okay)$/.test(low)) return false;
  const recent = extractRecentAssistantBodies(threadNorm, 2).join("\n").toLowerCase();
  return /\?|chahiye\?|bhej du|batao|prefer karoge|dono ke liye|brochure|map|details/.test(recent);
}

const ASSET_VIDEOS = {
  "singapore-miracle": "https://youtu.be/-6t81PuwAYw?si=d4PDHB8OQFEd_Qqc",
  "singapore-marina": "https://youtu.be/vuPRnuMkPfw?si=6gIqdS2_LolCYZFa",
  "singapore-one-street": "https://youtu.be/NKRHTXwnvC0?si=nT6FuVwByhSSiOvT",
  "the-grand-virasat": "https://youtu.be/SlyFH5_Ywa8?si=u2K7VvS0wOj6XprC",
  "the-grand-riyasat": "https://youtu.be/NQK_E1APFAI?si=6HmVAi67DMVcmVT-",
  "oracle-city": "https://youtu.be/HVzU7ZxuI4M?si=J9hZ3cdZGl3vRFil",
};

/** @deprecated — SSP policy: never share prices in chat. Kept only for regression detection. */
const ASSET_PRICE_HINTS = {};

function containsPriceDisclosure(text) {
  const t = String(text || "");
  if (/₹/.test(t)) return true;
  if (/\bindicative\s+(?:rate|price|band|pricing)/i.test(t)) return true;
  if (/\b(?:starting|from)\s+(?:₹|rs)/i.test(t)) return true;
  if (/\bper\s*sq\s*ft\b/i.test(t) && /\d/.test(t)) return true;
  if (/\b(?:rate|rates|price|pricing)\s*(?:is|are|:)\s*[\d₹]/i.test(t)) return true;
  if (/\d[\d,.]*\s*(?:lakh|lac|crore|cr)\b\s*(?:se|onwards|\+|available|start)/i.test(t)) return true;
  if (/\d[\d,.]*\s*(?:lakh|lac|crore|cr)\b/i.test(t) && !/\bbudget\b/i.test(t)) return true;
  return false;
}

function stripPricingFromText(text) {
  let t = String(text || "");
  t = t
    .split("\n")
    .filter((line) => {
      if (/\bbudget\b/i.test(line)) return true;
      if (/₹|rs\.?\s*\d|\d[\d,.]*\s*(?:lakh|lac|crore|cr\b)/i.test(line)) return false;
      if (/\bindicative\s+(?:rate|price|band)/i.test(line)) return false;
      if (/\bper\s*sq\s*ft\b/i.test(line) && /\d/.test(line)) return false;
      if (/\b(?:rate|rates|pricing|price\s*range)\b/i.test(line) && /\d/.test(line)) return false;
      return true;
    })
    .join("\n");
  t = t.replace(/~?\s*₹[\d,.]+\s*(?:lakh|lac|crore|cr)?/gi, "");
  t = t.replace(/\b(?:from|starting)\s+₹[\d,.]+[^.!?\n]*/gi, "");
  t = t.replace(/\b\d+(?:\.\d+)?\s*(?:lakh|lac|crore|cr)\b(?!\s*budget)[^.!?\n]*/gi, "");
  t = t.replace(/\brs\.?\s*[\d,.]+[^.!?\n]*/gi, "");
  return t.replace(/\n{3,}/g, "\n\n").trim();
}

function buildNoPriceReply(lead, threadNorm) {
  const who = toDisplayName(lead?.name) || "aap";
  const inbound = parseInboundDisplay(lead?.message_body || lead?.message || "");
  const slug =
    inferCustomerRequestedProjectSlug(inbound, threadNorm, lead) ||
    inferProjectSlugFromHayFull(String(lead?.primary_project_name || ""));
  const display = slug ? slugToDisplay(slug) : String(lead?.primary_project_name || "humara project").trim();
  const spName = String(lead?.primary_salesperson_name || lead?.assigned_to || "").trim();
  const spPhone = formatSpPhone(lead?.primary_salesperson_phone || lead?.salesperson_phone || "");
  const lines = [
    `${who}, bahut achha sawaal! 😊`,
    `${display} ke exact rates hum WhatsApp par share nahi karte — plot/flat size aur availability ke hisaab se quote alag hota hai.`,
    "Aap brochure se layout dekh sakte hain, ya site visit par location feel kar sakte hain — wahan sab clear ho jata hai.",
  ];
  if (spName && spPhone) {
    lines.push(`Personalised quote ke liye *${spName}* se baat karein 📞 ${spPhone}`);
  } else {
    lines.push("Personalised quote ke liye humaare specialist aapko guide karenge.");
  }
  lines.push("Brochure bhej doon, ya site visit fix karein?");
  return lines.join("\n\n");
}

function enforceNoPricePolicy(text, lead, threadNorm) {
  const inbound = parseInboundDisplay(lead?.message_body || lead?.message || "");
  const asksPrice =
    wantsPricingInquiry(inbound) || wantsPricingInquiryInThread(threadNorm);
  if (asksPrice) {
    return buildNoPriceReply(lead, threadNorm);
  }
  let t = stripPricingFromText(String(text || "").trim());
  if (containsPriceDisclosure(t)) {
    t = stripPricingFromText(t);
  }
  if (containsPriceDisclosure(t) || !t || t.length < 35) {
    return t;
  }
  return t;
}

const ASSET_BROCHURES = {
  "singapore-one-street": "https://drive.google.com/file/d/1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW/view?usp=sharing",
  "singapore-marina": "https://drive.google.com/file/d/1ktab6kgQSJqD2nFhlKThlQB6p-j7m5YN/view?usp=sharing",
  "singapore-miracle": "https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing",
  "oracle-city": "https://drive.google.com/file/d/1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM/view?usp=sharing",
  "the-grand-virasat": "https://drive.google.com/file/d/121pY5WL62w4yphKQXbSDdYYi6Aib1m-U/view?usp=sharing",
  "the-grand-riyasat": "https://drive.google.com/file/d/10V0nb7mi9mnvGTpxEMPl3rkB1d-NQzUI/view",
  "king-estate-maharaja": "https://drive.google.com/file/d/1SRzOvboNKWzffp4hXt4gwPgC8s3nYqRJ/view",
};

const ASSET_MAPS = {
  "singapore-one-street": "https://maps.app.goo.gl/rAoURH9VTtExLDXR8",
  "singapore-marina": "https://maps.app.goo.gl/4NjiLyUgbNYUACey7",
  "singapore-miracle": "https://maps.app.goo.gl/3eH1ySeSxVbbxaVp6",
  "the-grand-virasat": "https://maps.app.goo.gl/XaQGcu4ypmbJWABc7",
  "the-grand-riyasat": "https://maps.app.goo.gl/qARLDh4BzQHEtEAYA",
  "king-estate-maharaja": "https://maps.app.goo.gl/KP8Xc9WWfEyayhkY9",
  "oracle-city": "https://maps.app.goo.gl/1t9YakrLZu9JdJKL7",
  luxuria: "https://maps.app.goo.gl/hXJTLmqDvYa5aTEG9",
};

const ASSET_LOCATIONS = {
  "the-grand-virasat": "AB Bypass, Balya Kheda (near Emerald Heights), Indore",
  "the-grand-riyasat": "Super Corridor, Indore",
  "king-estate-maharaja": "Super Corridor, Indore",
  "singapore-miracle": "Navlakha Square, Indore",
  "singapore-marina": "Vijay Nagar, Indore",
  "singapore-one-street": "LIG Square, Mahalaxmi Nagar, Indore",
  "oracle-city": "Rau Bypass, Indore",
  luxuria: "Gari Pipalya, Indore",
};

const PROJECT_HINTS_ORDERED = [
  [/british\s*grand|\bbritish\b/i, "luxuria"],
  [/grand\s*virasat|\bvirasat\b/i, "the-grand-virasat"],
  [/grand\s*riyasat|\briyasat\b/i, "the-grand-riyasat"],
  [/king\s*estate|maharaja/i, "king-estate-maharaja"],
  [/oracle\s*city|\boracle\b|\brau\s*(?:circle|bypass|area|ka)?|\bdewas\s*road\b/i, "oracle-city"],
  [/one\s*street|\blig\s*square|\blig\b/i, "singapore-one-street"],
  [/navlakha|singapore\s*miracle|\bmiracle\b/i, "singapore-miracle"],
  [/singapore\s*marina|\bmarina\b/i, "singapore-marina"],
  [/luxuria|gari\s*pipalya/i, "luxuria"],
];

const SSP_DISPLAY_BY_SLUG = {
  "the-grand-virasat": "The Grand Virasat",
  "the-grand-riyasat": "Riyasat Mahal",
  "king-estate-maharaja": "Maharaja",
  "singapore-miracle": "Singapore Miracle",
  "singapore-marina": "Singapore Marina",
  "singapore-one-street": "Singapore One Street",
  "oracle-city": "Oracle City",
  luxuria: "Luxuria",
};

/** Per-project specialist — must match Supabase `projects.salesperson_*` (source of truth). */
const SSP_SALESPERSON_BY_SLUG = {
  "the-grand-virasat": { name: "Sunita", phone: "919644325000" },
  "the-grand-riyasat": { name: "Anil Sindhiya", phone: "919893412663" },
  "king-estate-maharaja": { name: "Kamal Rathore", phone: "917471106617" },
  "singapore-one-street": { name: "Priyanka", phone: "917471144333" },
  "singapore-miracle": { name: "Nayan Vagrecha", phone: "917471185956" },
  "singapore-marina": { name: "Pooja Joshi", phone: "917471170193" },
  "oracle-city": { name: "Nandan Kumar", phone: "917471173293" },
  luxuria: { name: "Dinesh", phone: "919644327000" },
  "brokers-form": { name: "Pooja Joshi", phone: "917471170193" },
};

/** Must match broker welcome catalog in patch_welcome_first_touch.py */
const BROKER_CATALOG_SLUGS = [
  "singapore-one-street",
  "singapore-marina",
  "singapore-miracle",
  "the-grand-virasat",
  "the-grand-riyasat",
  "king-estate-maharaja",
  "oracle-city",
  "luxuria",
];

function isBrokerLead(lead) {
  const kind = String(lead?.form_kind || lead?.extra?.form_kind || "").toLowerCase();
  const fid = String(lead?.form_id || lead?.extra?.form_id || "").trim();
  const slug = String(lead?.project_slug || lead?.primary_project?.name || "").toLowerCase();
  const proj = String(lead?.primary_project_name || lead?.property_interest || "");
  return (
    kind === "brokers" ||
    fid === "1545979390490154" ||
    slug === "brokers-form" ||
    lead?.is_broker_lead === true ||
    /\bbroker/i.test(proj)
  );
}

function isMetaBrokerLead(lead) {
  const src = String(lead?.primary_source || lead?.source || "").toLowerCase();
  const isMeta = src.includes("meta_lead") || src.includes("lead_form");
  return isMeta && isBrokerLead(lead);
}

function brokerLeadHasEngagement(lead, threadNorm) {
  if (!isBrokerLead(lead)) return false;
  const inbound = parseInboundDisplay(lead?.message_body || lead?.message || "");
  if (resolveBrokerCatalogPick(inbound, threadNorm)) return true;
  if (threadShowsBrokerCatalog(threadNorm)) return true;
  if (isRealCustomerFollowUp(inbound)) return true;
  if (welcomeAlreadySentInThread(threadNorm) && !isMetaFormEchoMessage(inbound, lead)) return true;
  const stage = String(lead?.stage || "new").toLowerCase();
  if (stage && stage !== "new") return true;
  if (lead?.brochure_sent || lead?.alternate_brochure_sent) return true;
  if (lead?.last_reply_at || lead?.last_contact_at) return true;
  const customerLines = (String(threadNorm || "").match(/(^|\n)Customer\s*:/gm) || []).length;
  if (customerLines >= 2 && !isMetaFormEchoMessage(inbound, lead)) return true;
  if (/(^|\n)(Vaani|Team)\s*:/m.test(String(threadNorm || ""))) return true;
  return false;
}

function shouldSuppressNewBrokerLead(lead, threadNorm) {
  return isBrokerLead(lead) && !brokerLeadHasEngagement(lead, threadNorm);
}

function threadShowsBrokerCatalog(threadNorm) {
  const t = String(threadNorm || "").toLowerCase();
  return (
    /ssg ke active projects/.test(t) ||
    /active projects.*aapke clients/.test(t) ||
    /1\)\s*singapore one street/.test(t)
  );
}

function resolveBrokerCatalogPick(inbound, threadNorm) {
  const s = String(inbound || "").trim();
  if (!s || !threadShowsBrokerCatalog(threadNorm)) return "";
  const m = s.match(/^(?:option\s*)?([1-8])(?:\)|\.|:)?\s*$/i);
  if (!m) return "";
  const idx = parseInt(m[1], 10) - 1;
  if (idx < 0 || idx >= BROKER_CATALOG_SLUGS.length) return "";
  return BROKER_CATALOG_SLUGS[idx];
}

function buildBrokerCatalogPickReply(lead, slug) {
  const who = toDisplayName(lead?.name) || "aap";
  const enriched = applyProjectAssetsToLead(lead, slug);
  const proj = slugToDisplay(slug);
  const brochure = ASSET_BROCHURES[slug] || String(enriched?.primary_brochure_url || "").trim();
  let msg = `Perfect ${who}! 😊 *${proj}* — great choice for your client.\n\n`;
  if (slug === "singapore-one-street") {
    msg += "Yahan 62 showrooms, 149 shops aur 171 offices hain — commercial ke liye strong option.\n\n";
  }
  if (brochure) {
    msg += `Yeh lo brochure:\n${brochure}\n\n`;
  }
  msg += "Aapke client ke liye kya preference hai — size, budget, ya site visit?";
  return msg;
}

function youTubeId(url) {
  const m = String(url || "").match(/(?:youtu\.be\/|v=|\/embed\/)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : "";
}

function youTubeUrlIsCatalogedForOtherProject(url, slug) {
  const id = youTubeId(url);
  if (!id) return false;
  return Object.entries(ASSET_VIDEOS).some(([s, catalogUrl]) => {
    if (s === slug || !catalogUrl) return false;
    return youTubeId(catalogUrl) === id;
  });
}

function videoForProjectSlug(slug, lead) {
  if (!slug) return "";
  if (Object.prototype.hasOwnProperty.call(ASSET_VIDEOS, slug)) {
    return ASSET_VIDEOS[slug] || "";
  }
  const crmSlug = inferProjectSlugFromHayFull(String(lead?.primary_project_name || ""));
  const crmVideo = String(lead?.primary_video_url || "").trim();
  if (crmSlug !== slug || !crmVideo) return "";
  if (youTubeUrlIsCatalogedForOtherProject(crmVideo, slug)) return "";
  return crmVideo;
}

function applyCustomerRequestedProjectFromInbound(lead, threadNorm) {
  const inboundForMedia = parseInboundDisplay(lead?.message_body || lead?.message || "");
  const mediaIntentSlug = inferCustomerRequestedProjectSlug(inboundForMedia, threadNorm, lead);
  if (!mediaIntentSlug) return lead || {};
  const inboundSlug = inferProjectSlugFromHayFull(String(inboundForMedia || ""));
  const crmSlug = inferProjectSlugFromHayFull(
    String(lead?.primary_project_name || lead?.property_interest || lead?.ad_project || ""),
  );
  if (
    (inboundSlug && inboundSlug === mediaIntentSlug) ||
    crmSlug !== mediaIntentSlug ||
    wantsPricingInquiry(inboundForMedia) ||
    /\b(video|वीडियो|vedio|brochure|broucer|broucher|rate|rates|price|pricing|kitna|interest|details|visit|site)\b/i.test(
      inboundForMedia,
    )
  ) {
    return applyProjectAssetsToLead(lead, mediaIntentSlug);
  }
  return lead || {};
}

function inferCustomerRequestedProjectSlug(inbound, threadNorm, lead) {
  if (isBrokerLead(lead)) {
    const pick = resolveBrokerCatalogPick(inbound, threadNorm);
    if (pick) return pick;
  }
  const customerLines = parseThreadMessages(threadNorm)
    .filter((m) => /^Customer$/i.test(m.role))
    .slice(-8)
    .map((m) => m.body);
  const hay = [String(inbound || ""), ...customerLines].join("\n");
  let slug = inferProjectSlugFromHayFull(hay);
  if (slug) return slug;
  const threadHay = String(threadNorm || "").slice(-4000);
  slug = inferProjectSlugFromHayFull(threadHay);
  if (slug) return slug;
  return inferProjectSlugFromHayFull(
    String(lead?.primary_project_name || lead?.property_interest || lead?.ad_project || ""),
  );
}

function wantsPricingInquiryInThread(threadNorm) {
  const customerLines = parseThreadMessages(threadNorm)
    .filter((m) => /^Customer$/i.test(m.role))
    .slice(-1)
    .map((m) => m.body)
    .join("\n");
  return wantsPricingInquiry(customerLines);
}

function wantsPricingInquiry(text) {
  const t = String(text || "").toLowerCase();
  if (/\b(video|वीडियो|vedio|youtube|clip)\b/.test(t)) return false;
  return (
    /\b(rate|rates|pricing|price|prices|cost|kitna|kya\s+rate|kitne\s+mein|kitne\s+ka|rupees|rs\.?|₹|per\s*sq\s*ft|sqft\s*rate)\b/.test(
      t,
    ) || /\b(price\s*range|rate\s*list|costing)\b/.test(t)
  );
}

function extractBudgetAmountText(text) {
  const s = String(text || "").trim();
  const m = s.match(/\b(\d+(?:\.\d+)?)\s*(lakh|lac|lacs|crore|cr)\b/i);
  if (!m) return "";
  const unit = /cr|crore/i.test(m[2]) ? "crore" : "lakh";
  return `${m[1]} ${unit}`;
}

function wantsBudgetFitReply(inbound) {
  const s = String(inbound || "").trim();
  if (!s) return false;
  if (wantsPricingInquiry(s)) return false;
  if (extractBudgetAmountText(s)) return true;
  return /\bbudget\b/i.test(s) && /\d/.test(s);
}

function buildBudgetFitReply(lead, threadNorm) {
  const inbound = parseInboundDisplay(lead?.message_body || lead?.message || "");
  const budget = extractBudgetAmountText(inbound) || String(lead?.budget || "").trim() || "budget";
  const slug =
    inferCustomerRequestedProjectSlug(inbound, threadNorm, lead) ||
    inferActiveProjectSlug("", threadNorm, lead);
  const enriched = slug ? applyProjectAssetsToLead(lead, slug) : lead || {};
  const project = String(enriched?.primary_project_name || slugToDisplay(slug) || "is project").trim();
  return (
    `${budget} budget noted. ${project} ke liye yeh workable range ho sakta hai; exact unit, floor aur availability ke hisaab se final option confirm hota hai.\n\n` +
    "Ek baar site dekhna best rahega, in-person feel aur available units dono clear ho jayenge.\n" +
    "Aap weekday ya weekend mein visit kar sakte ho?"
  );
}

function extractSqftRequirement(text) {
  const s = String(text || "").toLowerCase();
  const unit =
    /(?:sq\.?\s*ft|sqft|square\s*(?:feet|foot|fit|feat)|squire\s*(?:feet|foot|fit|feat)|s\.?\s*f\.?|s\.?\s*t\.?)/i;
  const range = s.match(new RegExp("\\b(\\d{2,5})\\s*(?:-|–|—|to|se|/|\\.)\\s*(\\d{2,5})\\s*" + unit.source, "i"));
  if (range) {
    const a = parseInt(range[1], 10);
    const b = parseInt(range[2], 10);
    if (Number.isFinite(a) && Number.isFinite(b)) return { min: Math.min(a, b), max: Math.max(a, b) };
  }
  const single = s.match(new RegExp("\\b(\\d{2,5})\\s*" + unit.source, "i"));
  if (single) {
    const n = parseInt(single[1], 10);
    if (Number.isFinite(n)) return { min: n, max: n };
  }
  return null;
}

function wantsSqftRequirementReply(inbound) {
  const s = String(inbound || "").trim();
  if (!s || wantsPricingInquiry(s)) return false;
  const req = extractSqftRequirement(s);
  if (!req) return false;
  return /\b(requirement|retirement|chahiye|chaiye|dekh|looking|need|plot|shop|office|commercial|residential|ghar|mujhe|miko|mujko)\b/i.test(
    s,
  );
}

function buildSqftRequirementReply(lead) {
  const inbound = parseInboundDisplay(lead?.message_body || lead?.message || "");
  const req = extractSqftRequirement(inbound);
  const size = req
    ? req.min === req.max
      ? `${req.min} sq ft`
      : `${req.min}-${req.max} sq ft`
    : "yeh size";
  const who = toDisplayName(lead?.name) || "aap";
  return (
    `${who} ji, ${size} requirement noted.\n\n` +
    "Agar aap Riyasat Mahal plot ke liye pooch rahe ho, toh wahan standard plot size 1800 sq ft hai, isliye 500-600 sq ft fit nahi hoga.\n\n" +
    "Smaller residential plot ke liye Oracle City mein 800/1000/1200 sq ft options dekh sakte hain. Commercial shop/office chahiye toh Singapore One Street better fit ho sakta hai.\n\n" +
    "Aap residential plot dekh rahe ho ya commercial shop/office?"
  );
}

function stripYouTubeUrls(text) {
  return String(text || "")
    .replace(/🎥\s*/g, "")
    .replace(/https?:\/\/(?:youtu\.be\/|youtube\.com\/)[^\s)\]]+/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function allProjectYouTubeUrlsExcept(slug) {
  const keep = slug ? ASSET_VIDEOS[slug] : "";
  return Object.entries(ASSET_VIDEOS)
    .filter(([s]) => s !== slug)
    .map(([, url]) => url)
    .filter((url) => url && url !== keep);
}

function inferProjectSlugFromHayFull(hay) {
  const t = String(hay || "");
  for (const [re, slug] of PROJECT_HINTS_ORDERED) {
    if (re.test(t)) return slug;
  }
  return "";
}

/** Reply text wins over stale CRM / older thread (fixes Virasat pitch + Miracle map blunder). */
function inferActiveProjectSlug(text, threadNorm, lead) {
  const replySlug = inferProjectSlugFromHayFull(String(text || "").slice(-2000));
  if (replySlug) return replySlug;
  const threadTail = String(threadNorm || "").split("\n").slice(-10).join("\n");
  const threadSlug = inferProjectSlugFromHayFull(threadTail);
  if (threadSlug) return threadSlug;
  return inferProjectSlugFromHayFull(
    String(lead?.primary_project_name || lead?.property_interest || lead?.ad_project || ""),
  );
}

function slugToDisplay(slug) {
  return SSP_DISPLAY_BY_SLUG[slug] || String(slug || "").replace(/-/g, " ");
}

function isDedicatedProjectSpPhone(phone) {
  const tail = String(phone || "").replace(/\D/g, "").slice(-10);
  if (!tail) return false;
  return Object.values(SSP_SALESPERSON_BY_SLUG).some((s) => s.phone.endsWith(tail));
}

function applyProjectAssetsToLead(lead, slug) {
  if (!slug) return lead || {};
  const display = slugToDisplay(slug);
  const mapFromCatalog = ASSET_MAPS[slug] || "";
  const locFromCatalog = ASSET_LOCATIONS[slug] || "";
  const brochureFromCatalog = ASSET_BROCHURES[slug] || "";
  const videoFromCatalog = videoForProjectSlug(slug, lead);
  const crmMapSlug = inferProjectSlugFromHayFull(
    String(lead?.primary_map_link || "") + " " + String(lead?.primary_location_text || ""),
  );
  const keepCrmMap = crmMapSlug === slug && String(lead?.primary_map_link || "").trim();

  let updated = {
    ...(lead || {}),
    primary_project_name: display,
    primary_location_text: locFromCatalog || String(lead?.primary_location_text || "").trim(),
    primary_brochure_url: brochureFromCatalog || String(lead?.primary_brochure_url || "").trim(),
    primary_video_url: videoFromCatalog,
    primary_map_link: mapFromCatalog || (keepCrmMap ? String(lead.primary_map_link).trim() : ""),
  };

  const dedicatedSp = SSP_SALESPERSON_BY_SLUG[slug];
  if (dedicatedSp) {
    updated.primary_salesperson_name = dedicatedSp.name;
    updated.primary_salesperson_phone = dedicatedSp.phone;
    updated.salesperson_phone = dedicatedSp.phone;
    updated.assigned_to = dedicatedSp.name;
  } else if (isDedicatedProjectSpPhone(lead?.primary_salesperson_phone)) {
    updated.primary_salesperson_name = "";
    updated.primary_salesperson_phone = "";
    updated.salesperson_phone = "";
  }
  return updated;
}

function alignLeadProjectWithReply(lead, text, threadNorm) {
  const activeSlug = inferActiveProjectSlug(text, threadNorm, lead);
  if (!activeSlug) return lead || {};
  const crmSlug = inferProjectSlugFromHayFull(
    String(lead?.primary_project_name || "") +
      " " +
      String(lead?.primary_location_text || "") +
      " " +
      String(lead?.primary_map_link || ""),
  );
  if (crmSlug === activeSlug && !inferProjectSlugFromHayFull(String(text || ""))) {
    return lead || {};
  }
  return applyProjectAssetsToLead(lead, activeSlug);
}

function stripMisalignedProjectMedia(text, lead, activeSlug) {
  let t = String(text || "").trim();
  if (!t || !activeSlug) return t;
  const crmSlug = inferProjectSlugFromHayFull(
    String(lead?.primary_project_name || "") +
      " " +
      String(lead?.primary_location_text || "") +
      " " +
      String(lead?.primary_map_link || ""),
  );
  if (!crmSlug || crmSlug === activeSlug) return t;

  const wrongDisplay = slugToDisplay(crmSlug);
  const wrongMap = ASSET_MAPS[crmSlug] || String(lead?.primary_map_link || "").trim();
  if (wrongDisplay && new RegExp(wrongDisplay.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(t)) {
    t = t.replace(
      new RegExp(
        `📍\\s*${wrongDisplay.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^\\n]*(?:\\n[^\\n]*)*`,
        "gi",
      ),
      "",
    );
  }
  if (wrongMap) {
    t = t.replace(new RegExp(wrongMap.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "");
  }
  for (const wrongUrl of allProjectYouTubeUrlsExcept(activeSlug)) {
    t = t.replace(new RegExp(wrongUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "");
  }
  for (const sp of Object.values(SSP_SALESPERSON_BY_SLUG)) {
    const spSlug = Object.keys(SSP_SALESPERSON_BY_SLUG).find((s) => SSP_SALESPERSON_BY_SLUG[s] === sp);
    if (spSlug === activeSlug) continue;
    const esc = sp.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t.replace(new RegExp(`Hamare specialist \\*?${esc}\\*?[^\\n]*`, "gi"), "");
    t = t.replace(new RegExp(`\\*?${esc}\\*?[^\\n]*`, "gi"), (m) => (m.includes("specialist") ? "" : m));
    const tail = sp.phone.slice(-10);
    t = t.replace(new RegExp(`\\+91\\s*${tail.slice(0, 5)}\\s*${tail.slice(5)}`, "g"), "");
    t = t.replace(new RegExp(`\\b${tail}\\b`, "g"), "");
  }
  if (/navlakha/i.test(t) && activeSlug === "the-grand-virasat") {
    t = t.replace(/[^\n]*navlakha[^\n]*/gi, "");
  }
  return t.replace(/\n{3,}/g, "\n\n").trim();
}

function wantsAllBrochures(hay) {
  const t = String(hay || "").toLowerCase();
  if (!/\b(brochure|brochures|project|projects|pdf)\b/.test(t)) return false;
  return (
    /\b(all|saare|sabhi|saari|har|every)\b/.test(t) ||
    /\bsaare brochure\b/.test(t) ||
    /\bsabhi brochure\b/.test(t) ||
    /\bsend all\b/.test(t)
  );
}

function allCatalogBrochureProjects() {
  return Object.keys(ASSET_BROCHURES)
    .filter((slug) => ASSET_BROCHURES[slug])
    .map((slug) => ({
      slug,
      label: slugToDisplay(slug),
      url: ASSET_BROCHURES[slug],
    }));
}

function wantsMultipleBrochures(inbound, threadNorm) {
  if (wantsCallingTime(inbound) || wantsCallBack(inbound)) return false;
  if (wantsPricingInquiry(inbound) || wantsPricingInquiryInThread(threadNorm)) return false;
  const inboundLow = String(inbound || "").toLowerCase();
  if (wantsLocation(inbound) || /\b(map|location|video|vedio|loc\b)\b/.test(inboundLow)) return false;
  const customerHay = parseThreadMessages(threadNorm)
    .filter((m) => /^Customer$/i.test(m.role))
    .slice(-8)
    .map((m) => m.body)
    .concat([String(inbound || "")])
    .join("\n")
    .toLowerCase();
  if (wantsAllBrochures(customerHay)) return true;
  if (!/\bdono\b/.test(customerHay) && !/\bboth\b/.test(customerHay)) return false;
  const hay = customerHay;
  if (/\bdono\b/.test(hay) && /\b(brochure|brochures|project|projects)\b/.test(hay)) return true;
  if (/\bboth\b/.test(hay) && /\bbrochure/.test(hay)) return true;
  if (/\bdono ke liye brochure/.test(hay)) return true;
  return false;
}

function resolveMultiBrochureProjects(inbound, threadNorm) {
  const inboundLow = String(inbound || "").toLowerCase();
  const recentHay = (
    inboundLow +
    "\n" +
    String(threadNorm || "")
      .split("\n")
      .slice(-10)
      .join("\n")
  ).toLowerCase();
  if (wantsAllBrochures(inboundLow + "\n" + recentHay)) {
    return allCatalogBrochureProjects();
  }
  const projects = [];
  const add = (slug, label) => {
    if (!projects.some((p) => p.slug === slug)) {
      projects.push({ slug, label, url: ASSET_BROCHURES[slug] });
    }
  };
  if (/one street|lig square|\blig\b|mahalaxmi/.test(recentHay)) {
    add("singapore-one-street", "Singapore One Street (LIG Square)");
  }
  if (/miracle|navlakha/.test(recentHay)) add("singapore-miracle", "Singapore Miracle (Navlakha)");
  if (/marina|vijay nagar/.test(inboundLow)) add("singapore-marina", "Singapore Marina (Vijay Nagar)");
  if (/oracle|rau bypass/.test(inboundLow)) add("oracle-city", "Singapore Oracle City (Rau Bypass)");
  if (projects.length >= 2) return projects.slice(0, 2).filter((p) => p.url);
  if (/\bdono\b/.test(recentHay)) {
    return [
      {
        slug: "singapore-one-street",
        label: "Singapore One Street (LIG Square)",
        url: ASSET_BROCHURES["singapore-one-street"],
      },
      {
        slug: "singapore-miracle",
        label: "Singapore Miracle (Navlakha)",
        url: ASSET_BROCHURES["singapore-miracle"],
      },
    ].filter((p) => p.url);
  }
  return projects.filter((p) => p.url);
}

function countDistinctBrochureUrls(text) {
  const urls = String(text || "").match(DRIVE_FILE_URL_RE) || [];
  return new Set(urls.map((u) => u.replace(/\s/g, ""))).size;
}

/** Google Drive file links — stop at /view (do not swallow glued prose via \\S+). */
const DRIVE_FILE_URL_RE =
  /https?:\/\/drive\.google\.com\/file\/d\/[a-zA-Z0-9_-]+(?:\/view(?:\?[^\s]*)?)?/gi;

const PROTECTED_URL_RES = [
  DRIVE_FILE_URL_RE,
  /https?:\/\/maps\.app\.goo\.gl\/[A-Za-z0-9]+/gi,
  /https?:\/\/goo\.gl\/maps\/[A-Za-z0-9]+/gi,
  /https?:\/\/(?:www\.)?youtu\.be\/[^\s]+/gi,
  /https?:\/\/(?:www\.)?youtube\.com\/[^\s]+/gi,
];

function replaceProtectedUrls(text, replacer) {
  let t = String(text || "");
  for (const re of PROTECTED_URL_RES) {
    t = t.replace(re, replacer);
  }
  return t;
}

function canonicalDriveUrlMap() {
  const map = {};
  for (const url of Object.values(ASSET_BROCHURES)) {
    const m = String(url || "").match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (m) map[m[1]] = String(url).replace(/\s/g, "");
  }
  return map;
}

/** Rejoin Drive URLs split across lines (model mobile-layout glitch: ...?usp=sh / a / r / i / n / g). */
function rejoinSplitDriveUrls(text) {
  const byId = canonicalDriveUrlMap();
  return String(text || "").replace(
    /https?:\/\/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)(?:\/view)?(?:\?[^\n]*)?(?:\n[ \t]*[a-z=][ \t]*){0,12}/gi,
    (match, id) => byId[id] || match.split("\n")[0].trim(),
  );
}

/** Replace any Drive file link with the canonical brochure URL when we know the file id. */
function canonicalizeDriveBrochureUrls(text) {
  const byId = canonicalDriveUrlMap();
  return String(text || "").replace(
    /https?:\/\/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)(?:\/view)?(?:\?[^\s\n]*)?/gi,
    (match, id) => byId[id] || match.replace(/\s/g, ""),
  );
}

/** Split prose accidentally glued after /view (e.g. viewIsme → view + Isme). */
function repairGluedDriveUrls(text) {
  return String(text || "")
    .replace(/\/view(?=[A-Za-z\u0900-\u097F])/gi, "/view\n\n")
    .replace(/(\?usp=sharing)(?=[A-Za-z\u0900-\u097F])/gi, "$1\n\n");
}

function threadContainsBrochureUrl(threadNorm, brochureUrl) {
  const fileId = String(brochureUrl || "").match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (!fileId) return false;
  return String(threadNorm || "").includes(fileId[1]);
}

function threadContainsWrongBrochureForSlug(threadNorm, slug) {
  if (!slug) return false;
  const correct = ASSET_BROCHURES[slug];
  if (!correct) return false;
  if (threadContainsBrochureUrl(threadNorm, correct)) return false;
  for (const [otherSlug, url] of Object.entries(ASSET_BROCHURES)) {
    if (otherSlug === slug || !url) continue;
    if (threadContainsBrochureUrl(threadNorm, url)) return true;
  }
  return false;
}

function buildBrochureResendReply(lead, slug, opts) {
  const who = toDisplayName(lead?.name) || "aap";
  const resolvedSlug =
    slug ||
    inferCustomerRequestedProjectSlug(
      parseInboundDisplay(lead?.message_body || lead?.message || ""),
      "",
      lead,
    ) ||
    inferProjectSlugFromHayFull(String(lead?.primary_project_name || ""));
  const enriched = resolvedSlug ? applyProjectAssetsToLead(lead, resolvedSlug) : lead || {};
  const proj = String(enriched?.primary_project_name || "project").trim();
  const brochure =
    (resolvedSlug && ASSET_BROCHURES[resolvedSlug]) ||
    String(enriched?.primary_brochure_url || "").trim();
  if (!brochure) return "";
  return `Yeh lo brochure, ${who}! 😊\n${brochure}\n\nIsme ${proj} ke saare details hain — layout, amenities, aur location info.\nKoi sawaal ho toh batayein!`;
}

function wantsBrochureResend(inbound) {
  return /\b(brochure|broucer|broucher|brochur|pdf|pamphlet)\b/i.test(String(inbound || ""));
}

function buildMultiBrochureBundle(lead, threadNorm) {
  const inbound = parseInboundDisplay(lead?.message_body || lead?.message || "");
  if (!wantsMultipleBrochures(inbound, threadNorm)) return "";
  const projects = resolveMultiBrochureProjects(inbound, threadNorm);
  if (projects.length < 2) return "";
  const who = toDisplayName(lead?.name) || "aap";
  const intro =
    projects.length > 2
      ? `Bilkul ${who}! 😊 Saare SSP projects ke brochures:`
      : `Bilkul ${who}! 😊 Dono projects ke brochure:`;
  const parts = [intro];
  for (const p of projects) {
    parts.push(`\n\n${p.label}:\n${p.url}`);
  }
  parts.push("\n\nKoi sawaal ho toh batayein!");
  return parts.join("");
}

function buildMandatoryAssetReply(lead, threadNorm) {
  const who = toDisplayName(lead?.name) || "aap";
  const inbound = parseInboundDisplay(lead?.message_body || lead?.message || "");
  if (wantsCallingTime(inbound)) return buildCallingTimeReply(lead);
  if (isBrokerLead(lead)) {
    const pick = resolveBrokerCatalogPick(inbound, threadNorm);
    if (pick) return buildBrokerCatalogPickReply(lead, pick);
  }
  const low = inbound.toLowerCase();
  const threadLow = String(threadNorm || "").toLowerCase();
  const mediaSlug = inferCustomerRequestedProjectSlug(inbound, threadNorm, lead);
  const enriched = mediaSlug ? applyProjectAssetsToLead(lead, mediaSlug) : lead || {};
  const project = String(enriched?.primary_project_name || "").trim();
  const brochure =
    String(enriched?.primary_brochure_url || "").trim() ||
    (mediaSlug && ASSET_BROCHURES[mediaSlug]) ||
    "";
  const mapLink = String(enriched?.primary_map_link || enriched?.primary_map_url || enriched?.maps_link || "").trim();

  const multi = buildMultiBrochureBundle(lead, threadNorm);
  if (multi) return multi;

  if (/\blig\b|one\s*street|mahalaxmi/.test(low + " " + threadLow) && !/\bdono\b/.test(low)) {
    return `${who}, bilkul! Singapore One Street (LIG Square) ka brochure:\n${ASSET_BROCHURES["singapore-one-street"]}\n\nYahan 62 showrooms, 149 shops aur 171 offices hain. Koi specific size ya budget batayein?`;
  }
  if (isAffirmativeToRecentAsk(threadNorm, inbound)) {
    if (/commercial|one street|dono/.test(threadLow)) {
      return `Perfect ${who}! 😊 Dono brochures:\n\n*Singapore One Street (LIG):*\n${ASSET_BROCHURES["singapore-one-street"]}\n\n*Singapore Miracle (Navlakha):*\n${ASSET_BROCHURES["singapore-miracle"]}\n\nKoi sawaal ho toh batayein!`;
    }
    if (brochure) return `Perfect ${who}! 😊 Yeh lo brochure:\n${brochure}\n\nKoi sawaal ho toh batayein!`;
  }
  if (/\b(map|location|kahan|kidhar)\b/.test(low)) {
    let map = mapLink;
    if (!map) {
      const projHay = String(lead?.primary_project_name || "").toLowerCase() + " " + low + " " + threadLow;
      if (/oracle|rau bypass/.test(projHay)) map = ASSET_MAPS["oracle-city"];
      else if (/virasat|grand virasat|kanadiya|balya kheda|emerald heights/.test(projHay))
        map = ASSET_MAPS["the-grand-virasat"] || "";
      else if (/miracle|navlakha/.test(projHay)) map = ASSET_MAPS["singapore-miracle"];
      else map = ASSET_MAPS.luxuria;
    }
    if (map) return `Bilkul ${who}! 📍 ${project}\n\n🗺️ Google Maps:\n${map}\n\nAur kuch chahiye toh batayein!`;
  }
  if (/\b(brochure|broucer|broucher|details)\b/.test(low) && brochure) {
    return `Bilkul ${who}! 😊 Yeh lo ${project} ka brochure:\n${brochure}\n\nKoi sawaal ho toh batayein!`;
  }
  if (wantsPricingInquiry(inbound) || wantsPricingInquiryInThread(threadNorm)) {
    return buildNoPriceReply(lead, threadNorm);
  }
  if (/\b(chahiye|details|batao|bataiye|lig)\b/.test(low)) {
    return `${who}, main yahan hoon! 😊 Kaunsa project — Miracle, One Street (LIG), ya aur? Brochure turant bhej dungi.`;
  }
  if (/\b(maam|meri bat)\b/.test(low)) {
    return `Hi ${who}! 😊 Haan bilkul, bataiye kis project ki details chahiye — main turant brochure bhej deti hoon.`;
  }
  return "";
}

function isInvestmentIntent(messageBody) {
  return /\b(invest(?:ment)?|investment\s+ke\s+liye|roi|rental|appreciation|passive)\b/i.test(
    String(messageBody || ""),
  );
}

function threadHasRecentInvestmentAsk(threadNorm, lead) {
  const inbound = String(lead?.message_body || lead?.message || "");
  if (isInvestmentIntent(inbound)) return true;
  const msgs = parseThreadMessages(threadNorm).filter((m) => /^Customer$/i.test(m.role));
  return msgs.slice(-5).some((m) => isInvestmentIntent(m.body));
}

function responseHasPortfolioBreadth(text) {
  const hay = String(text || "").toLowerCase();
  const keys = ["one street", "marina", "oracle", "virasat", "miracle", "commercial", "showroom"];
  const hits = keys.filter((k) => hay.includes(k));
  return hits.length >= 2 || (hits.length >= 1 && /\bcommercial\b/.test(hay));
}

function shouldOverrideWithInvestmentCrossSell(lead, threadNorm, text) {
  if (!threadHasRecentInvestmentAsk(threadNorm, lead)) return false;
  return !responseHasPortfolioBreadth(text);
}

function buildInvestmentCrossSellReply(lead) {
  const who = toDisplayName(lead?.name) || "aap";
  const primary = String(
    lead?.primary_project_name || lead?.property_interest || "Singapore Miracle",
  ).trim();
  return `${who}, investment ke liye SSG portfolio strong hai:

• ${primary} — flats + shops/offices (Navlakha)
• Singapore One Street — premium showrooms & retail
• Singapore Marina — commercial + residential

Shops/showrooms One Street & Miracle mein zyada demand; flats rental ke liye bhi achhe hain. Commercial prefer karenge ya residential?`;
}

function recentAssistantPushedSiteVisit(threadNorm) {
  const recent = extractRecentAssistantBodies(threadNorm, 3).join("\n").toLowerCase();
  return /\b(site visit|weekday|weekend|saturday|sunday|slot fix|confirm kar)\b/.test(recent);
}

function shouldSuppressOutboundReply(lead, threadNorm) {
  const inbound = parseInboundDisplay(lead?.message_body || lead?.message || "");
  if (isExplicitCustomerRequest(inbound)) return false;
  if (isAffirmativeToRecentAsk(threadNorm, inbound)) return false;
  if (!isSoftAcknowledgment(inbound)) return false;
  if (isDeferralAck(inbound)) return true;
  if (recentAssistantPushedSiteVisit(threadNorm) && isSoftAcknowledgment(inbound)) return true;
  return false;
}

function isShortContinuationFragment(text) {
  const s = parseInboundDisplay(text)
    .trim()
    .toLowerCase()
    .replace(/[!.,?]+$/g, "")
    .replace(/\s+/g, " ");
  if (!s) return false;
  if (isExplicitCustomerRequest(s)) return false;
  return s.length <= 14 && /^(ha|haan|haa|yes|ok|okay|sir|madam|mam|ji|se|ka|ke|ko|aur|and|then|to|theek|thik)$/.test(s);
}

function buildShortAcknowledgementReply(lead, threadNorm) {
  const inbound = parseInboundDisplay(lead?.message_body || lead?.message || "");
  const recent = recentAssistantText(threadNorm, 5);
  const spName = String(lead?.primary_salesperson_name || "").trim();
  const who = spName || (/priyanka/i.test(recent) ? "Priyanka mam" : "team");

  if (isDeferralAck(inbound)) {
    return "Theek hai, noted. Jab aap ready ho, yahin message kar dena.";
  }
  if (/number|nmbr|call|phone|bol|bool|bata|mam|sir/i.test(inbound) || /call|number|phone|mam|priyanka/i.test(recent)) {
    return `Bilkul, main ${who} ko note forward kar dungi. Aapka latest message unhe share kar diya jayega.`;
  }
  if (recentAssistantPushedSiteVisit(threadNorm)) {
    return "Noted. Site visit wali baat confirm hai; timing change karni ho ya koi doubt ho toh yahin message kar dena.";
  }
  return "Theek hai, noted. Main yahin hoon; koi bhi question ho toh message kar dena.";
}

function normalizedRepeatKey(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\+?\d[\d\s-]{7,}\d/g, " ")
    .replace(/[^\w\u0900-\u097F]+/g, " ")
    .replace(/\b(hi|hello|hey|hii|namaste|ji|sir|mam|maam|bilkul|perfect|great|wonderful|😊|🙏)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenSimilarity(a, b) {
  const aa = new Set(normalizedRepeatKey(a).split(" ").filter((x) => x.length > 2));
  const bb = new Set(normalizedRepeatKey(b).split(" ").filter((x) => x.length > 2));
  if (!aa.size || !bb.size) return 0;
  let inter = 0;
  for (const x of aa) if (bb.has(x)) inter++;
  return inter / Math.min(aa.size, bb.size);
}

function looksLikeRepeatedAssistantReply(text, threadNorm) {
  const t = normalizedRepeatKey(text);
  if (!t || t.length < 30) return false;
  const recent = extractRecentAssistantBodies(threadNorm, 5);
  return recent.some((prev) => {
    const p = normalizedRepeatKey(prev);
    if (!p || p.length < 30) return false;
    if (p.includes(t) || t.includes(p)) return true;
    return tokenSimilarity(t, p) >= 0.72;
  });
}

function makeReplyNonRepeating(text, lead, threadNorm) {
  const t = String(text || "").trim();
  const inbound = parseInboundDisplay(lead?.message_body || lead?.message || "");
  if (!t) return t;
  if (isExplicitCustomerRequest(inbound)) return t;
  if (
    recentAssistantPushedSiteVisit(threadNorm) &&
    (isSoftAcknowledgment(inbound) || isShortContinuationFragment(inbound))
  ) {
    return buildShortAcknowledgementReply(lead, threadNorm);
  }
  if (looksLikeRepeatedAssistantReply(t, threadNorm)) {
    return buildShortAcknowledgementReply(lead, threadNorm);
  }
  return t;
}

function shouldSuppressNearDuplicateInbound(lead, threadNorm) {
  const inbound = parseInboundDisplay(lead?.message_body || lead?.message || "");
  const key = normalizedRepeatKey(inbound);
  if (!key || key.length < 4) return false;
  const wantsSp =
    wantsSalespersonContact(inbound) ||
    wantsSalespersonIdentity(inbound);
  const expectedSpName = String(lead?.primary_salesperson_name || "").trim();
  const expectedSpTail = String(lead?.primary_salesperson_phone || "").replace(/\D/g, "").slice(-10);
  const msgs = parseThreadMessages(threadNorm);
  const customerIdx = [];
  for (let i = 0; i < msgs.length; i++) {
    if (/^Customer$/i.test(msgs[i].role)) customerIdx.push(i);
  }
  if (customerIdx.length < 2) return false;
  const lastIdx = customerIdx[customerIdx.length - 1];
  const lastKey = normalizedRepeatKey(msgs[lastIdx].body);
  if (tokenSimilarity(key, lastKey) < 0.9 && !(key.includes(lastKey) || lastKey.includes(key))) return false;
  for (let c = customerIdx.length - 2; c >= 0; c--) {
    const prevIdx = customerIdx[c];
    const prevKey = normalizedRepeatKey(msgs[prevIdx].body);
    if (!prevKey || prevKey.length < 4) continue;
    const same = tokenSimilarity(key, prevKey) >= 0.86 || key.includes(prevKey) || prevKey.includes(key);
    if (!same) continue;
    const assistantBetween = msgs.slice(prevIdx + 1, lastIdx).filter((m) => /^(Vaani|Team)$/i.test(m.role));
    const answered = wantsSp
      ? assistantBetween.some((m) => {
          const body = String(m.body || "");
          const digits = body.replace(/\D/g, "");
          if (expectedSpName && new RegExp(expectedSpName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(body))
            return true;
          if (expectedSpTail && digits.includes(expectedSpTail)) return true;
          return /\b(salesperson|sales\s*person|specialist|agent|executive)\b/i.test(body) && /\+91|\d{10}/.test(body);
        })
      : assistantBetween.length > 0;
    if (answered) return true;
  }
  return false;
}

/** Same signals as Claude user message — CRM can lag; thread is authoritative in the same execution. */
function threadSaysOngoingConversation(threadNorm, threadMsgCount) {
  const tn = String(threadNorm || "");
  const tmc = Number(threadMsgCount || 0) || 0;
  if (tmc >= 2) return true;
  if (/(^|\n)(Vaani|Team)\s*:/m.test(tn)) return true;
  const customerLines = (tn.match(/(^|\n)Customer\s*:/gm) || []).length;
  return customerLines >= 2;
}

function isBareGreeting(messageBody) {
  const s = String(messageBody || "")
    .trim()
    .toLowerCase()
    .replace(/[!.,?]+$/g, "")
    .replace(/\s+/g, " ");
  return /^(hi|hii|hey|hello|namaste|good\s*(morning|afternoon|evening)|gm)(\s+there)?$/.test(s);
}

function isCtwaContextLead(lead) {
  return (
    lead?.ctwa_matched === true ||
    String(lead?.ctwa_matched || "").toLowerCase() === "true" ||
    String(lead?.source || lead?.primary_source || "")
      .toLowerCase()
      .includes("ctwa") ||
    !!String(lead?.ctwa_project_slug || "").trim()
  );
}

function buildOrganicGreetingReply(lead) {
  const who = toDisplayName(lead?.name) || "there";
  return (
    `Hi ${who}! 😊 Main Vaani hoon, Sarthak Singapore Group se.\n\n` +
    "Indore mein hamare kai premium projects hain — apartments, commercial aur plotted townships.\n\n" +
    "Aap kis type ki property dekh rahe hain? Project ka naam bata dijiye (jaise Marina / Riyasat / Miracle) — main brochure aur site visit details arrange kar deti hoon."
  );
}

/**
 * When Supabase thread is empty (wrong lead_id, logging lag) but the customer is clearly mid-conversation
 * (product words, follow-ups), treat as ongoing so we strip a wrongly regenerated full intro.
 * Bare "Hi" / short greetings return false — first-touch + brochure-in-one-bubble stays intact.
 */
function inboundSuggestsMidConversation(messageBody) {
  const s = String(messageBody || "").trim();
  if (s.length < 4) return false;
  return /\b(villa|villas|bhk|apartment|apartments|flat|flats|shop|shops|plot|brochure|pdf|price|cost|rate|pricing|layout|layouts|floor|amenities|east|west|facing|invest|investment|self[\s-]*use|visit|site|location|interested|details?|confirm|yes|haan|theek|ok|okay|bata|bhej|send|spec|sqft|carpet)\b/i.test(
    s,
  );
}

function shouldApplyIntroStrip(lead, threadNorm, threadMsgCount) {
  const stage = String(lead?.stage || "new").toLowerCase();
  const brochure = !!(lead?.brochure_sent || lead?.alternate_brochure_sent);
  const crmSaysOngoing = stage !== "new" || brochure;
  return (
    crmSaysOngoing ||
    threadSaysOngoingConversation(threadNorm, threadMsgCount) ||
    inboundSuggestsMidConversation(lead?.message_body)
  );
}

function stripFirstSentenceIfSubstantialRest(text, minScan) {
  const t = text.trim();
  const maxScan = Math.min(t.length, 720);
  for (let i = minScan; i < maxScan; i++) {
    const ch = t[i];
    if ((ch === "." || ch === "!" || ch === "?") && t[i + 1] === " ") {
      const rest = t.slice(i + 2).trim();
      if (rest.length >= 12 && /[A-Za-z\u0900-\u097F]/.test(rest.charAt(0))) return rest;
    }
  }
  return text;
}

function stripBoilerplateReintro(text, lead, threadNorm, threadMsgCount) {
  const t = String(text || "").trim();
  if (!shouldApplyIntroStrip(lead, threadNorm, threadMsgCount)) return t;
  if (!looksLikeVaaniIntroOpen(t)) return t;
  if (t.includes("\n\n")) {
    const parts = t
      .split(/\n\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      const first = parts[0];
      if (first.length <= 800) {
        const rest = parts.slice(1).join("\n\n").trim();
        if (rest) return rest;
      }
    }
  }
  const rest = stripFirstSentenceIfSubstantialRest(t, 45);
  return rest !== t ? rest : t;
}

function toDisplayName(rawName) {
  const n = String(rawName || "").trim().replace(/\s+/g, " ");
  if (!n) return "";
  const low = n.toLowerCase();
  if (/^(test|followup|follow-up|whatsapp lead|unknown|user|lead|na|n\/a|there|customer|test user|test lead|demo|whatsapp)$/.test(low)) return "";
  const first = n.split(" ")[0] || "";
  if (/^(test|followup|demo)$/i.test(first)) return "";
  return first;
}

function fixVaaniHindiFeminine(text) {
  let t = String(text || "");
  t = t.replace(/\bsocha aapko touch karta hoon\b/gi, "socha aapko touch karti hoon");
  t = t.replace(/\btouch karta hoon\b/gi, "touch karti hoon");
  t = t.replace(/\bkarwa deta hoon\b/gi, "karwa deti hoon");
  t = t.replace(/\barrange karwa deta\b/gi, "arrange karwa deti");
  t = t.replace(/\bkar sakta hoon\b/gi, "kar sakti hoon");
  t = t.replace(/\bkar dunga\b/gi, "kar dungi");
  t = t.replace(/\bMaine aapke email par([^\n]+?) bheja hai\b/gi, "Maine aapke email par$1 bheji hai");
  t = t.replace(/\bMaine aapko([^\n]+?) bheja hai\b/gi, "Maine aapko$1 bheji hai");
  t = t.replace(/\b(theek hai|bilkul|haan|okay|ok),?\s*samjha\b/gi, "$1, samjhi");
  t = t.replace(/\bmain\s+samjha\b/gi, "main samjhi");
  t = t.replace(/\bmaine\s+samjha\b/gi, "maine samjhi");
  t = t.replace(/\bsamajh\s+gaya\b/gi, "samajh gayi");
  t = t.replace(/\bsamajh\s+gya\b/gi, "samajh gayi");
  return t;
}

function fixBadSalutation(text, rawName) {
  let t = String(text || "").trim();
  const first = toDisplayName(rawName);
  t = t.replace(/^((?:hi|hey|hello|hii|namaste)[!,.\s]*)+mr\.?\/?ms\.?\s+\S+[!,.\s]*/i, first ? `$1${first}! ` : "$1");
  if (!first) {
    t = t.replace(/^((?:hi|hey|hello|hii|namaste)[!,.\s]*)(followup|follow-up|test|demo|user|lead|customer)\s*[!,.]?\s*/i, "$1");
  } else {
    t = t.replace(/^((?:hi|hey|hello|hii|namaste)[!,.\s]*)(followup|follow-up|test|demo)\s*[!,.]?\s*/i, `$1${first}! `);
  }
  return fixVaaniHindiFeminine(t);
}

function stripLeadingGreeting(text, rawName) {
  let t = String(text || "").trim();
  if (!t) return t;
  const first = toDisplayName(rawName);
  if (first) {
    const esc = first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t.replace(new RegExp(`^((?:hi|hey|hello|hii|namaste)[!,.\s]*)+${esc}[,!.\s]*`, "i"), "").trim();
  }
  return t.replace(/^((?:hi|hey|hello|hii|namaste)[!,.\s]*)+/i, "").trim();
}

function enforceFirstTouchVaaniIntro(text, lead, threadNorm, threadMsgCount) {
  const t = String(text || "").trim();
  if (!t) return t;
  const stageRaw = String(lead?.stage || "new").toLowerCase();
  const brochure = !!(lead?.brochure_sent || lead?.alternate_brochure_sent);
  const customerLines = (String(threadNorm || "").match(/(^|\n)Customer\s*:/gm) || []).length;
  const hasAssistant = /(^|\n)(Vaani|Team)\s*:/m.test(String(threadNorm || ""));
  const explicitFirstTurn = !hasAssistant && stageRaw === "new" && !brochure && threadMsgCount <= 1 && customerLines <= 1;
  if (!explicitFirstTurn) return t;
  if (/\bvaani\b/i.test(t)) return t;
  const who = toDisplayName(lead?.name) || "there";
  const body = stripLeadingGreeting(t, lead?.name);
  const intro = `Hi ${who}! 😊 Main Vaani hoon, Sarthak Singapore Group se.`;
  return body ? `${intro}\n\n${body}` : intro;
}

let response = $input.first().json;
if (
  response &&
  response.body &&
  typeof response.body === "object" &&
  !Array.isArray(response.body) &&
  response.body.content &&
  !response.content
) {
  response = response.body;
}
if (typeof response === "string") {
  try {
    response = JSON.parse(response);
  } catch (e) {
    /* keep string */
  }
}

let text = "";
const content = response && response.content;
if (Array.isArray(content)) {
  const textChunks = [];
  for (const block of content) {
    if (!block) continue;
    if (block.type === "thinking" || block.type === "redacted_thinking") continue;
    if (block.type === "text" && typeof block.text === "string" && block.text.trim().length) {
      textChunks.push(block.text.trim());
    }
  }
  if (textChunks.length) {
    text = textChunks.join("\n\n");
  }
  if (!text) {
    for (const block of content) {
      if (block && typeof block.text === "string" && block.text.length) {
        text = block.text;
        break;
      }
    }
  }
}

if (!text && response && response.type === "error") {
  const err = response.error || response;
  const raw = String(err.message || JSON.stringify(err) || "").toLowerCase();
  if (/\boverload|overloaded|529\b/.test(raw)) {
    text = "Thank you for your message. I am checking details and will reply in a moment.";
  } else {
    text = "Thank you for your message. Our team will respond shortly.";
  }
}
if (!text && response && response.error) {
  const raw = String(response.error.message || JSON.stringify(response.error) || "").toLowerCase();
  if (/\boverload|overloaded|529\b/.test(raw)) {
    text = "Thank you for your message. I am checking details and will reply in a moment.";
  } else {
    text = "Thank you for your message. Our team will respond shortly.";
  }
}

function formatSpPhone(digits) {
  const d = String(digits || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.length === 12 && d.startsWith("91")) {
    return "+91 " + d.slice(2, 7) + " " + d.slice(7);
  }
  if (d.length === 10) return "+91 " + d.slice(0, 5) + " " + d.slice(5);
  return "+" + d;
}

function parseThreadMessages(threadNorm) {
  const lines = String(threadNorm || "").split("\n");
  const msgs = [];
  let cur = null;
  for (const line of lines) {
    const m = line.match(/^(Customer|Vaani|Team)\s*:\s*(.*)/i);
    if (m) {
      if (cur) msgs.push(cur);
      cur = { role: m[1], body: m[2].trim() };
    } else if (cur && line.trim()) {
      cur.body += (cur.body ? "\n" : "") + line.trim();
    }
  }
  if (cur) msgs.push(cur);
  return msgs;
}

function extractRecentAssistantBodies(threadNorm, limit = 5) {
  const msgs = parseThreadMessages(threadNorm);
  const bodies = [];
  for (let i = msgs.length - 1; i >= 0 && bodies.length < limit; i--) {
    if (/^(Vaani|Team)$/i.test(msgs[i].role)) bodies.unshift(msgs[i].body);
  }
  return bodies;
}

function recentAssistantText(threadNorm, limit = 5) {
  return extractRecentAssistantBodies(threadNorm, limit).join("\n");
}

function trimToMaxWords(text, maxWords) {
  const urls = [];
  let t = String(text || "").trim();
  if (!t) return t;
  t = replaceProtectedUrls(t, (m) => {
    urls.push(m);
    return `__URL${urls.length - 1}__`;
  });
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) {
    return t.replace(/__URL(\d+)__/g, (_, i) => urls[Number(i)] || "");
  }
  const sentences = t.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [t];
  const last = sentences[sentences.length - 1]?.trim() || "";
  const lastIsQuestion = /\?\s*$/.test(last);
  const lastWords = last.split(/\s+/).filter(Boolean).length;

  if (lastIsQuestion && lastWords < maxWords) {
    let out = "";
    let wc = 0;
    const budget = maxWords - lastWords;
    for (let i = 0; i < sentences.length - 1; i++) {
      const s = sentences[i].trim();
      const sw = s.split(/\s+/).filter(Boolean).length;
      if (wc > 0 && wc + sw > budget) break;
      if (wc === 0 && sw > budget) break;
      out += (out ? " " : "") + s;
      wc += sw;
    }
    out = (out ? out + " " : "") + last;
    return out.replace(/__URL(\d+)__/g, (_, i) => urls[Number(i)] || "").trim();
  }

  let out = "";
  let wc = 0;
  for (const raw of sentences) {
    const s = raw.trim();
    const sw = s.split(/\s+/).filter(Boolean).length;
    if (wc === 0 && sw > maxWords) {
      return words
        .slice(0, maxWords)
        .join(" ")
        .replace(/__URL(\d+)__/g, (_, i) => urls[Number(i)] || "");
    }
    if (wc > 0 && wc + sw > maxWords) break;
    out += (out ? " " : "") + s;
    wc += sw;
  }
  if (out && wc >= 6 && wc <= maxWords) {
    return out.replace(/__URL(\d+)__/g, (_, i) => urls[Number(i)] || "").trim();
  }
  return words
    .slice(0, maxWords)
    .join(" ")
    .replace(/__URL(\d+)__/g, (_, i) => urls[Number(i)] || "");
}

function threadHasVisitDetailsBundle(threadNorm, lead) {
  const bodies = extractRecentAssistantBodies(threadNorm, 15);
  const name = String(lead?.primary_salesperson_name || "").trim();
  const tail = String(lead?.primary_salesperson_phone || "").replace(/\D/g, "").slice(-10);
  const mapLink = String(lead?.primary_map_link || "").trim();
  const esc = name ? name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "";
  for (const body of bodies) {
    const hasMap =
      /maps\.app\.goo\.gl|goo\.gl\/maps/i.test(body) || (mapLink && body.includes(mapLink));
    const hasPhone = !!(tail && body.replace(/\D/g, "").includes(tail));
    const hasName = esc && new RegExp(esc, "i").test(body);
    if (hasMap && hasPhone && hasName) return true;
  }
  return false;
}

function inboundShowsSiteVisitIntent(messageBody) {
  const s = String(messageBody || "").trim();
  if (!s) return false;
  return /\b(visit|site\s*visit|dekhna|dekh\s*lenge|dekh\s*sakte|aana|aa\s*sakte|weekday|weekend|sunday|monday|tuesday|wednesday|thursday|friday|saturday|kab\s*(aau|aa|free)|free\s*ho|time\s*fix|schedule|book\s*visit|site\s*par|this\s*weekend|next\s*weekend)\b/i.test(
    s,
  );
}

function replyLeadsToSiteVisit(text) {
  return /\b(weekday\s*(ya|or)\s*weekend|weekend\s*(ya|or)\s*weekday|site\s*visit|visit\s*kar|site\s*dekh|receive karenge|dikhayenge|kab\s*aap\s*free|visit\s*ke\s*liye|visit\s*confirm)\b/i.test(
    String(text || ""),
  );
}

function conversationQualifiedForVisit(threadNorm) {
  return /\b(budget|lacs|lac|crore|sq\s*ft|sqft|bhk|shop|office|showroom|50\s*lacs)\b/i.test(
    String(threadNorm || ""),
  );
}

function isSiteVisitIntentPhase(lead, threadNorm, text) {
  const inbound = String(lead?.message_body || lead?.message || "").trim();
  if (inboundShowsSiteVisitIntent(inbound)) return true;
  if (replyLeadsToSiteVisit(text)) return true;
  return conversationQualifiedForVisit(threadNorm) && /\b(visit|weekday|weekend|site)\b/i.test(text);
}

function isVisitDetailsBundleTurn(lead, threadNorm, text) {
  if (threadHasVisitDetailsBundle(threadNorm, lead)) return false;
  return isSiteVisitIntentPhase(lead, threadNorm, text);
}

function enforceSiteVisitDetailsBundle(text, lead) {
  const activeSlug = inferActiveProjectSlug(text, "", lead);
  let effectiveLead = activeSlug ? applyProjectAssetsToLead(lead, activeSlug) : lead || {};
  let t = stripMisalignedProjectMedia(String(text || "").trim(), lead, activeSlug);
  const mapLink = String(effectiveLead?.primary_map_link || "").trim();
  const locText = String(effectiveLead?.primary_location_text || "").trim();
  const projName =
    String(effectiveLead?.primary_project_name || effectiveLead?.property_interest || "").trim() || "Project";
  const spName = String(effectiveLead?.primary_salesperson_name || "").trim();
  const spPhone = formatSpPhone(effectiveLead?.primary_salesperson_phone || "");
  const tail = String(effectiveLead?.primary_salesperson_phone || "").replace(/\D/g, "").slice(-10);

  const mapSlug = inferProjectSlugFromHayFull(mapLink);
  if (activeSlug && mapSlug && mapSlug !== activeSlug) {
    effectiveLead = { ...effectiveLead, primary_map_link: ASSET_MAPS[activeSlug] || "" };
  }

  const finalMap = String(effectiveLead?.primary_map_link || "").trim();
  const hasMap = (finalMap && t.includes(finalMap)) || /maps\.app\.goo\.gl|goo\.gl\/maps/i.test(t);
  const hasPhone = !!(tail && t.replace(/\D/g, "").includes(tail));
  const hasName =
    spName && new RegExp(spName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(t);

  const extras = [];
  if (locText && !t.includes(locText)) {
    extras.push("📍 " + projName + "\n" + locText);
  }
  if (finalMap && !hasMap) {
    extras.push("🗺️ Google Maps:\n" + finalMap);
  }
  if (spName && spPhone && (!hasName || !hasPhone)) {
    extras.push(
      "Hamare specialist *" +
        spName +
        "* site par milenge.\n📞 " +
        spPhone +
        "\nCall karke apna time fix kar sakte ho.",
    );
  }
  if (extras.length) t = (t ? t + "\n\n" : "") + extras.join("\n\n");
  return t.trim();
}

function protectUrls(text) {
  const urls = [];
  const t = replaceProtectedUrls(text, (m) => {
    urls.push(m.replace(/[ \t]+/g, ""));
    return `__URL${urls.length - 1}__`;
  });
  return { text: t, urls };
}

function restoreUrls(text, urls) {
  return String(text || "").replace(/__URL(\d+)__/g, (_, i) => urls[Number(i)] || "");
}

function fixBrokenUrls(text) {
  let t = rejoinSplitDriveUrls(String(text || ""))
    .replace(/https?:\/\/drive\.\s*google\.\s*com/gi, "https://drive.google.com")
    .replace(/https?:\/\/(?:www\.\s*)?youtu\.\s*be/gi, "https://youtu.be")
    .replace(/https?:\/\/(?:www\.\s*)?youtube\.\s*com/gi, "https://youtube.com")
    .replace(/(\?)\s+usp=/gi, "?usp=");
  t = replaceProtectedUrls(t, (url) =>
    url.replace(/\.\s+/g, ".").replace(/\?\s+/g, "?").replace(/\/\s+/g, "/"),
  );
  t = repairGluedDriveUrls(t);
  return canonicalizeDriveBrochureUrls(t);
}

/**
 * Strips leaked JS `.replace()` backreferences (`$1`, `$2`, ...). SSP/Vaani text never legitimately
 * contains a `$` followed by digits (prices are ₹/Rs/lakh/crore only), so any `$\d+` here is always
 * leakage — including when glued directly onto a word with no boundary, e.g. "milenge$1" — and is
 * safe to remove unconditionally rather than only at whitespace/punctuation boundaries.
 */
function stripLeakedReplacementPlaceholders(text) {
  return String(text || "")
    .replace(/\$\d+/g, "")
    .replace(/(^|\s)(\d+\))\s+\2(?=\s|$)/g, "$1$2")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function stripDuplicateBlocks(text, threadNorm, opts) {
  const preserveVisitBundle = !!(opts && opts.preserveVisitBundle);
  const forceMap = !!(opts && opts.forceMap);
  let t = String(text || "").trim();
  if (!t) return t;
  const recent = recentAssistantText(threadNorm, 6);
  const original = t;

  if (
    !preserveVisitBundle &&
    !forceMap &&
    /maps\.app\.goo\.gl|goo\.gl\/maps/i.test(recent) &&
    /maps\.app\.goo\.gl|goo\.gl\/maps/i.test(t)
  ) {
    t = t
      .replace(/(?:🗺️\s*)?(?:Google Maps:\s*)?https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\S+/gi, "")
      .replace(/(?:Navlakha|Project|Site)\s+location\s+ka\s+map\s*:?\s*/gi, "")
      .trim();
  }

  if (!preserveVisitBundle && /\+91[\d\s]{10,14}/.test(recent) && !isVisitConfirmReply(t)) {
    t = t
      .replace(
        /(?:Hamare|Our)\s+(?:\w+\s+){0,3}specialist[^.!?]*(?:\+91[\d\s]{10,14})[^.!?]*[.!?]?\s*/gi,
        "",
      )
      .replace(/Unka number (?:hai )?(?:\+91[\d\s]{10,14})[^.!?]*[.!?]?\s*/gi, "")
      .replace(/Aap directly (?:inhe|unhe) call kar sakte ho\.?\s*/gi, "")
      .replace(/\b(?:Miracle\s+)?specialist\s+\w+[^.!?]*(?:\+91[\d\s]{10,14})[^.!?]*[.!?]?\s*/gi, "")
      .trim();
  }

  if (/navlakha|footfall|visibility|prime location|excellent connectivity/i.test(recent)) {
    t = t
      .replace(
        /[^.!?]{0,100}(?:Navlakha Square|Navlakha location|footfall|visibility|prime location|excellent connectivity)[^.!?]*[.!?]?\s*/gi,
        "",
      )
      .trim();
  }

  t = t.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  t = t.replace(/^[,.\-:\s]+/, "").trim();
  t = t.replace(/(?:—\s*)?(?:yeh raha map|location ka map)\s*:?\s*(?=\n|$)/gi, "");
  t = rejoinSplitDriveUrls(t);
  const protectedUrls = protectUrls(t);
  t = protectedUrls.text;
  t = t.replace(/([.!?])([A-Za-z\u0900-\u097F])/g, "$1 $2");
  t = t.replace(/(\d{5,6})\s+([A-Z\u0900-\u097F])/g, "$1. $2");
  t = restoreUrls(t, protectedUrls.urls);
  t = fixBrokenUrls(t);

  const meaningful = t.replace(/[^\w\u0900-\u097F]/g, "").length;
  if (meaningful < 8 && original.replace(/[^\w\u0900-\u097F]/g, "").length >= 8) {
    t = original
      .replace(/https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\S+/gi, "")
      .replace(/(?:Hamare|Our)\s+specialist[^.!?]*[.!?]?\s*/gi, "")
      .replace(/[ \t]{2,}/g, " ")
      .trim();
  }
  return t;
}

function isVisitConfirmReply(text) {
  const t = String(text || "").trim();
  if (!t || /\?\s*$/.test(t)) return false;
  return (
    /\b(visit confirm|confirmed for|confirm ho gaya|booked for|receive karenge|site par receive)\b/i.test(t) &&
    /\b(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|\d+\s*(?:am|pm))\b/i.test(t)
  );
}

function applyBrevityAndDedupe(text, lead, threadNorm, threadMsgCount) {
  let t = String(text || "").trim();
  if (!t) return t;
  if (countDistinctBrochureUrls(t) >= 2) {
    return fixBrokenUrls(t);
  }
  const bundleTurn = isVisitDetailsBundleTurn(lead, threadNorm, t);
  const inboundForDedupe = parseInboundDisplay(lead?.message_body || lead?.message || "");
  const wantsSpContact = wantsSalespersonContact(inboundForDedupe);
  const forceMap = wantsLocation(inboundForDedupe);
  t = stripDuplicateBlocks(t, threadNorm, { preserveVisitBundle: bundleTurn, forceMap });
  const ongoing = shouldApplyIntroStrip(lead, threadNorm, threadMsgCount);
  const priorAssistant = extractRecentAssistantBodies(threadNorm, 20).length;
  let maxOngoing = 45;
  if (bundleTurn) maxOngoing = 95;
  else if (priorAssistant <= 1) maxOngoing = 68;
  else if (priorAssistant <= 3) maxOngoing = 55;
  if (ongoing) {
    t = stripRepeatedHiOpener(t, lead, threadNorm, threadMsgCount);
    const spName = String(lead?.primary_salesperson_name || "").trim();
    const recent = recentAssistantText(threadNorm, 4);
    if (!bundleTurn && spName && new RegExp(spName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(recent)) {
      const esc = spName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      t = t
        .replace(new RegExp(`${esc}[^.!?]{0,80}(?:specialist|number hai|call kar)[^.!?]*[.!?]?\\s*`, "gi"), "")
        .replace(new RegExp(`(?:^|\\s)${esc}(?=\\s+[A-Z\u0900-\u097F])`, "gi"), " ")
        .trim();
    }
    if (/^(Perfect|Great|Wonderful),?\s+\w+[!,\s]*/i.test(t) && /^(?:Perfect|Great|Wonderful)/im.test(recentAssistantText(threadNorm, 4))) {
      t = t.replace(/^(Perfect|Great|Wonderful),?\s+\w+[!,\s]*/i, "").trim();
      t = t.replace(/^😊\s*/, "").trim();
    }
    if (!bundleTurn && !wantsSpContact && /\?/.test(t)) {
      t = t
        .replace(/(?:Our|Hamare)\s+specialist[^.!?]*[.!?]?\s*/gi, "")
        .replace(/Unka number[^.!?]*[.!?]?\s*/gi, "")
        .replace(/\+91[\d\s]{10,14}/g, "")
        .trim();
    }
    t = trimToMaxWords(t, maxOngoing);
  } else {
    t = trimToMaxWords(t, 72);
  }
  if (!t.replace(/[^\w\u0900-\u097F]/g, "").length) {
    t = trimToMaxWords(String(text || "").trim(), ongoing ? maxOngoing : 72);
  }
  return fixBrokenUrls(t.trim());
}

function inferProjectSlugFromHay(hay) {
  return inferProjectSlugFromHayFull(hay);
}

function alignLeadSalespersonWithThread(lead, text, threadNorm) {
  const slug = inferActiveProjectSlug(text, threadNorm, lead);
  if (!slug || !SSP_SALESPERSON_BY_SLUG[slug]) return lead || {};
  const expected = SSP_SALESPERSON_BY_SLUG[slug];
  const current = String(lead?.primary_salesperson_phone || "").replace(/\D/g, "");
  if (current.endsWith(expected.phone.slice(-10))) return lead || {};
  return {
    ...(lead || {}),
    primary_salesperson_name: expected.name,
    primary_salesperson_phone: expected.phone,
    salesperson_phone: expected.phone,
    assigned_to: expected.name,
    primary_project_name: slugToDisplay(slug),
  };
}

function swapWrongSalespersonPhonesInText(text, lead) {
  let t = String(text || "");
  const tail = String(lead?.primary_salesperson_phone || "")
    .replace(/\D/g, "")
    .slice(-10);
  const name = String(lead?.primary_salesperson_name || "").trim();
  if (!tail || !name) return t;
  const display = "+91 " + tail.slice(0, 5) + " " + tail.slice(5);
  const wrongTails = Object.values(SSP_SALESPERSON_BY_SLUG)
    .map((s) => s.phone.slice(-10))
    .filter((x) => x !== tail);
  for (const wrong of wrongTails) {
    const spaced = wrong.slice(0, 5) + " " + wrong.slice(5);
    t = t.replace(new RegExp(`\\+91\\s*${wrong.slice(0, 5)}\\s*${wrong.slice(5)}`, "gi"), display);
    t = t.replace(new RegExp(`\\+91\\s*${spaced}`, "gi"), display);
    const wrongSp = Object.values(SSP_SALESPERSON_BY_SLUG).find((s) => s.phone.endsWith(wrong));
    if (wrongSp) t = t.replace(new RegExp(wrongSp.name, "gi"), name);
  }
  return t.trim();
}

function enforceProjectSalesperson(text, lead, threadNorm) {
  let t = String(text || "").trim();
  const name = String(lead?.primary_salesperson_name || "").trim();
  const phone = String(lead?.primary_salesperson_phone || "").replace(/\D/g, "");
  if (!name || !phone) return t;
  const display = formatSpPhone(phone);
  const tail = phone.slice(-10);
  const hasInText =
    tail &&
    t.replace(/\D/g, "").includes(tail) &&
    new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(t);
  if (hasInText) return t;

  const recent = recentAssistantText(threadNorm, 4);
  if (
    tail &&
    recent.replace(/\D/g, "").includes(tail) &&
    new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(recent)
  ) {
    return t;
  }

  const endsWithQuestion = /\?\s*$/.test(t.trim());
  const visitConfirm =
    /\b(visit confirm|receive karenge|site par receive|confirmed for)\b/i.test(t) &&
    !endsWithQuestion;
  const visitish =
    visitConfirm &&
    /\b(\d+\s*(?:am|pm)|visit|Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)\b/i.test(t);
  if (!visitish) return t;
  t = t.replace(/\+91\s*83195\s*55230/gi, display);
  t = t.replace(/83195\s*55230/gi, display.replace(/^\+91\s*/, ""));
  if (t.replace(/\D/g, "").includes(tail)) {
    if (!new RegExp(name, "i").test(t)) {
      t = t.replace(/(specialist|team member)([^.!\n]{0,40})(\+91[\d\s]{10,14})?/i, "$1 " + name + " — " + display);
    }
    return t;
  }
  if (/specialist|team member|contact:/i.test(t)) {
    t = t.replace(/(specialist|team member)([^.!\n]*)(\+91[\d\s]{10,14})?/i, "$1 " + name + " — " + display);
  } else if (/address and contact/i.test(t)) {
    t = t.replace(/address and contact:([^.!\n]+)/i, "address and contact:$1 Our specialist " + name + " will meet you — " + display);
  } else if (visitConfirm) {
    t += "\n\nHamare specialist *" + name + "* site par receive karenge.\n📞 " + display + ".";
  }
  return t;
}

function wantsLocation(inbound) {
  const s = String(inbound || "").trim();
  if (!s) return false;
  if (/button_reply/i.test(s) && /location/i.test(s)) return true;
  try {
    const j = JSON.parse(s);
    const title = String(j?.button_reply?.title || j?.title || "").toLowerCase();
    if (title.includes("location") || title.includes("map")) return true;
  } catch (e) {
    /* not JSON */
  }
  return (
    /\b(location|\bloc\b|google\s*maps?|maps?\s*link|gmaps|directions?|pin\s*drop|kahan\s*hai|kaha\s*hai|kidhar|address\s*(bhej|send|share|do|de)|location\s*(bhej|send|share|do|de|on)|send\s*(the\s*)?location|share\s*(the\s*)?location|exact\s*location|site\s*location|map\s*pe|maps\s*pe)\b/i.test(
      s,
    ) || /\bmap\s+of\b/i.test(s) || /\b(site|road)\b/i.test(s) && /\b(map|rau|dewas|location)\b/i.test(s)
  );
}

function textPromisesLocationWithoutMap(text) {
  const t = String(text || "");
  if (/maps\.app\.goo\.gl|goo\.gl\/maps/i.test(t)) return false;
  return (
    /\b(exact location|yeh lo.*location|location map|google maps|📍|rau bypass|dewas road|site location|map link|location —)\b/i.test(
      t,
    ) || (/rau bypass|dewas road/i.test(t) && !/https?:\/\//i.test(t))
  );
}

function textPromisesBrochureWithoutUrl(text) {
  const t = String(text || "");
  if (/drive\.google\.com\/file\/d\//i.test(t)) return false;
  return /\b(brochure|pdf)\b/i.test(t) && /\b(ready|share|bhej|bhejti|bhejungi|kar\s+rahi|deti|dungi|link|details\s+isme)\b/i.test(t);
}

function recentCustomerAskedLocation(threadNorm, limit = 4) {
  const msgs = parseThreadMessages(threadNorm).filter((m) => /^Customer$/i.test(m.role));
  const recent = msgs.slice(Math.max(0, msgs.length - limit));
  return recent.some((m) => wantsLocation(parseInboundDisplay(m.body)));
}

function ensureMapLinkPresent(text, lead, threadNorm) {
  const inboundRaw = parseInboundDisplay(lead?.message_body || lead?.message || "");
  if (wantsSalespersonContact(inboundRaw) || wantsSalespersonIdentity(inboundRaw)) return String(text || "").trim();
  const threadAskedLocation = recentCustomerAskedLocation(threadNorm);
  const needsMap = wantsLocation(inboundRaw) || threadAskedLocation || textPromisesLocationWithoutMap(text);
  if (!needsMap) return String(text || "").trim();

  const slug =
    inferProjectSlugFromHayFull(inboundRaw) ||
    inferCustomerRequestedProjectSlug("", threadNorm, lead) ||
    inferProjectSlugFromHayFull(String(text || "")) ||
    inferProjectSlugFromHayFull(String(lead?.primary_project_name || lead?.property_interest || ""));
  if (!slug) return String(text || "").trim();

  const enriched = applyProjectAssetsToLead(lead, slug);
  const mapLink = String(enriched?.primary_map_link || ASSET_MAPS[slug] || "").trim();
  if (!mapLink) return String(text || "").trim();
  if (String(text || "").includes(mapLink)) return String(text || "").trim();

  const mapOnly =
    (wantsLocation(inboundRaw) || threadAskedLocation) &&
    !/\b(brochure|broucer|broucher|video|vedio|rate|price|pricing|kitna)\b/i.test(inboundRaw);
  if (mapOnly) {
    const direct = buildLocationMapReply(enriched, slug);
    if (direct) return direct;
  }

  const locText = String(enriched?.primary_location_text || ASSET_LOCATIONS[slug] || "").trim();
  const block = [
    locText && !String(text || "").includes(locText) ? "📍 " + locText : "",
    "🗺️ Google Maps:\n" + mapLink,
  ]
    .filter(Boolean)
    .join("\n\n");
  return (String(text || "").trim() ? String(text || "").trim() + "\n\n" : "") + block;
}

function enforceProjectLocation(text, lead) {
  const inboundRaw = String(lead?.message_body || lead?.message || "");
  const inbound = parseInboundDisplay(inboundRaw);
  if (wantsSalespersonContact(inbound) || wantsSalespersonIdentity(inbound)) return String(text || "").trim();
  if (!wantsLocation(inboundRaw) && !wantsLocation(inbound)) return String(text || "").trim();

  const inboundSlug =
    inferProjectSlugFromHayFull(inbound) ||
    inferProjectSlugFromHayFull(String(lead?.primary_project_name || lead?.property_interest || ""));
  const mapOnly =
    wantsLocation(inbound) &&
    !/\b(brochure|broucer|broucher|video|vedio|rate|price|pricing|kitna)\b/i.test(inbound);
  if (mapOnly && inboundSlug) {
    const direct = buildLocationMapReply(lead, inboundSlug);
    if (direct) return direct;
  }

  const activeSlug = inboundSlug || inferActiveProjectSlug(text, "", lead);
  const effectiveLead = activeSlug ? applyProjectAssetsToLead(lead, activeSlug) : lead || {};
  let t = stripMisalignedProjectMedia(String(text || "").trim(), lead, activeSlug);
  const mapLink = String(effectiveLead?.primary_map_link || "").trim();
  const locText = String(effectiveLead?.primary_location_text || "").trim();
  const projName =
    String(effectiveLead?.primary_project_name || effectiveLead?.property_interest || "Project").trim();
  const spName = String(effectiveLead?.primary_salesperson_name || "").trim();
  const spPhone = formatSpPhone(effectiveLead?.primary_salesperson_phone || "");

  if (mapLink) {
    t = t
      .replace(/\bsearch (it |)on Google Maps[^.!\n]*/gi, "")
      .replace(/\byou can see (it |)(on |)Google Maps[^.!\n]*/gi, "")
      .replace(/\bsee (it |)(on |)Google Maps[^.!\n]*/gi, "")
      .trim();
    if (!t.includes(mapLink)) {
      const block = [
        "📍 " + projName,
        locText || "",
        "🗺️ Google Maps:\n" + mapLink,
      ]
        .filter(Boolean)
        .join("\n\n");
      t = (t ? t + "\n\n" : "") + block;
    }
    t = t.replace(/\s*—\s*\.\s*$/m, "").trim();
  } else if (locText && !t.includes(locText)) {
    t = (t ? t + "\n\n" : "") + "📍 " + locText;
  }

  if (spName && spPhone) {
    const tail = String(effectiveLead?.primary_salesperson_phone || "").replace(/\D/g, "").slice(-10);
    const hasPhone = tail && t.replace(/\D/g, "").includes(tail);
    const hasName = new RegExp(spName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(t);
    if (!hasPhone || !hasName) {
      t +=
        "\n\nHamare specialist *" +
        spName +
        "* se baat kar sakte hain.\n📞 " +
        spPhone;
    }
  }
  return t.trim();
}

function highlightFlatAndFloor(text) {
  let t = String(text || "");
  t = t.replace(/(\d[\d,]*)\s*(?:sq\.?\s*ft|SqFt|SQFT|sqft)/gi, (_, n) => `*${n.replace(/,/g, "")} sq ft*`);
  t = t.replace(/(\d+)\s*(?:BHK|bhk)/g, (_, n) => `*${n} BHK*`);
  t = t.replace(
    /\b(ground\s+floor|basement|upper\s+ground|(?:\d+(?:st|nd|rd|th))\s+floor)\b/gi,
    (m) => `*${m.replace(/\s+/g, " ")}*`,
  );
  return t.replace(/\*(\*([^*]+)\*)\*/g, "*$2*").replace(/\*\*([^*]+)\*\*/g, "*$1*");
}

function boldSalespersonInText(text, lead) {
  const name = String(lead?.primary_salesperson_name || "").trim();
  if (!name || name.length < 3) return String(text || "");
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return String(text || "").replace(new RegExp(`(?<!\\*)\\b${esc}\\b(?!\\*)`, "gi"), `*${name}*`);
}

function splitProseLines(block) {
  return block
    .replace(/([.!?])\s+(?=[A-Z\u0900-\u097F*😊👍])/g, "$1\n")
    .replace(/,\s+(?=Main |Aap |Yeh |Hamare |Site |Kya |Kab |Exact |Perfect |Great |For )/g, ",\n")
    .trim();
}

function numberProjectOptions(t) {
  const re =
    /\*?(?:Singapore (?:One Street|Marina|Miracle|Oracle City)|The Grand (?:Virasat|Riyasat)|King Estate Maharaja|Luxuria)\*?/gi;
  const matches = t.match(re) || [];
  if (matches.length < 2 || /(^|\s)\d+\)/.test(t)) return t;
  const distinct = new Set(matches.map((m) => m.replace(/\*/g, "").toLowerCase()));
  if (distinct.size < 2) return t;
  let n = 0;
  return t.replace(re, (x) => {
    n += 1;
    const bare = x.replace(/\*/g, "");
    return `${n}) *${bare}*`;
  });
}

function normalizeProjectOptionNumbering(text) {
  let t = String(text || "");
  const project =
    "(Singapore (?:One Street|Marina|Miracle|Oracle City)|The Grand (?:Virasat|Riyasat)|King Estate Maharaja|Luxuria)";

  // Repair malformed markdown produced from "1) *Project*" becoming "*1) *Project**".
  t = t.replace(new RegExp(`\\*(\\d+)\\)\\s+\\*${project}\\*\\*`, "gi"), "$1) *$2*");

  // Collapse repeated list prefixes: "1) 1) *Singapore Marina*" -> "1) *Singapore Marina*".
  t = t.replace(new RegExp(`\\b(\\d+)\\)\\s+\\1\\)\\s+(\\*?${project}\\*?)`, "gi"), "$1) $2");

  // Collapse repeated prefixes when the first marker was accidentally bolded:
  // "*1) 1) *Singapore Marina**" -> "1) *Singapore Marina*".
  t = t.replace(new RegExp(`\\*(\\d+)\\)\\s+\\1\\)\\s+\\*${project}\\*\\*`, "gi"), "$1) *$2*");

  // Collapse repeated prefixes when markdown wraps the second prefix:
  // "1) *1) Singapore Marina*" -> "1) *Singapore Marina*".
  t = t.replace(new RegExp(`\\b(\\d+)\\)\\s+\\*\\1\\)\\s+${project}\\*`, "gi"), "$1) *$2*");

  t = t.replace(new RegExp(`\\*(\\d+)\\)\\s+\\*${project}\\*\\*`, "gi"), "$1) *$2*");

  return t.replace(/\*\*([^*]+)\*\*/g, "*$1*");
}

function structureWhatsAppProse(text) {
  let t = String(text || "").trim();
  if (!t) return t;
  t = t.replace(/\\n/g, "\n");

  t = t.replace(
    /^((?:Got it|Perfect|Great|Bilkul|Sure|Wonderful|Thanks|Thank you)[^.!?\n]*[!?.])\s+/i,
    "$1\n\n",
  );
  t = t.replace(/([.!?])\s+([\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}])/gu, "$1\n\n$2");
  t = t.replace(
    /\b((?:\d+|two|teen|do)\s+strong\s+options?\s+hain?|options?\s+hain?|choices?\s+hain?)\s+—\s+/gi,
    "$1:\n\n",
  );
  t = t.replace(/\)\s+ya\s+(?=\*?(?:Singapore|The Grand|King Estate|Luxuria))/gi, ")\n\n");
  t = t.replace(/\s+ya\s+(?=\*?(?:Singapore|The Grand|King Estate|Luxuria))/gi, "\n\n");
  t = numberProjectOptions(t);
  t = normalizeProjectOptionNumbering(t);
  t = t.replace(/([.!)])\s+(Aap\s+[^?\n]{8,}\?)\s*$/i, "$1\n\n$2");
  t = t.replace(/([.!)])\s+(Kya\s+[^?\n]{8,}\?)\s*$/i, "$1\n\n$2");
  t = t.replace(/\s+—\s+(?=[A-Za-z\u0900-\u097F][^?\n]{3,}\?)\s*$/u, "\n\n");
  t = t.replace(/([.!?])\s+(For\s+[^,]+,\s)/i, "$1\n\n$2");

  return t.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function polishWhatsAppLayout(text, lead) {
  let t = structureWhatsAppProse(fixBrokenUrls(String(text || "").trim()));
  if (!t) return t;

  const urlProt = protectUrls(t);
  t = urlProt.text;
  t = highlightFlatAndFloor(t);
  t = boldSalespersonInText(t, lead);
  t = restoreUrls(t, urlProt.urls);

  const blocks = t.split(/\n\n+/).map((b) => b.trim()).filter(Boolean);
  const out = [];
  for (const block of blocks) {
    if (/^(📍|🗺️|🎥|https?:\/\/|Bilkul!|Hamare specialist|Site visit)/i.test(block)) {
      if (block.startsWith("🗺️") && /https?:\/\//.test(block) && !block.includes("\n")) {
        out.push(block.replace(/(🗺️[^:\n]*:?)\s+(https?:\/\/\S+)/i, "$1\n$2"));
      } else if (block.startsWith("📍") && block.includes(" — ") && !block.includes("\n")) {
        out.push(block.replace(/\s*—\s*/, "\n"));
      } else {
        out.push(block);
      }
      continue;
    }
    if (/drive\.google\.com|maps\.app\.goo\.gl|youtu\.be/i.test(block)) {
      out.push(block);
      continue;
    }
    out.push(splitProseLines(block));
  }
  t = out.join("\n\n");
  t = t.replace(/([^\n]) (https?:\/\/\S+)/g, "$1\n$2");
  t = t.replace(/(?<!📞\s)(\n|^)(\+91\s[\d\s]{10,14})(?!\n)/g, "$1📞 $2");
  t = t.replace(/(📞\s\+91[\d\s]{10,14})\s*([A-Za-z\u0900-\u097F])/g, "$1\n\n$2");
  return t.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function buildLocationMapReply(lead, slug) {
  const who = toDisplayName(lead?.name) || "aap";
  const enriched = slug ? applyProjectAssetsToLead(lead, slug) : lead || {};
  const projName = String(enriched?.primary_project_name || "Project").trim();
  const mapLink = String(enriched?.primary_map_link || ASSET_MAPS[slug] || "").trim();
  const locText = String(enriched?.primary_location_text || ASSET_LOCATIONS[slug] || "").trim();
  if (!mapLink) return "";
  const lines = [`Bilkul ${who}! 📍 ${projName}`];
  if (locText) lines.push(locText);
  lines.push("🗺️ Google Maps:\n" + mapLink);
  lines.push("Aur kuch chahiye toh batayein!");
  return lines.join("\n\n");
}

function buildVideoOrMapFallbackReply(lead, slug, threadNorm) {
  const who = toDisplayName(lead?.name) || "aap";
  const display = slug ? slugToDisplay(slug) : String(lead?.primary_project_name || "project").trim();
  const video = videoForProjectSlug(slug, lead);
  if (video) return "";
  const mapReply = buildLocationMapReply(lead, slug);
  if (mapReply) {
    return `${who}, ${display} ke liye abhi dedicated video upload ho raha hai — tab tak exact location share kar rahi hoon:\n\n${mapReply}`;
  }
  return `${who}, ${display} ke liye video jald share hogi. Tab tak site visit fix karein ya specialist se baat karein?`;
}

function enforceProjectMedia(text, lead, threadNorm) {
  let t = String(text || "").trim();
  const inboundRaw = parseInboundDisplay(lead?.message_body || lead?.message || "");
  if (wantsCallingTime(inboundRaw)) return buildCallingTimeReply(lead);
  const inbound = inboundRaw.toLowerCase();
  const threadNormStr = String(threadNorm || "");

  if (wantsMultipleBrochures(inboundRaw, threadNormStr)) {
    const bundle = buildMultiBrochureBundle(lead, threadNormStr);
    if (bundle) return bundle;
  }

  const wantsPricing = wantsPricingInquiry(inboundRaw) || wantsPricingInquiryInThread(threadNormStr);
  const wantsVideo =
    !wantsPricing && /\b(video|वीडियो|vedio|youtube|clip)\b/i.test(inboundRaw);
  const wantsBrochure =
    !wantsPricing && /\b(brochure|broucer|broucher|brochur|pdf|photo|photos|details|detail)\b/i.test(inboundRaw);

  if (wantsPricing) {
    return enforceNoPricePolicy(stripYouTubeUrls(t), lead, threadNormStr);
  }

  const mediaSlug = inferCustomerRequestedProjectSlug(inboundRaw, threadNormStr, lead);
  const brochure =
    (mediaSlug && ASSET_BROCHURES[mediaSlug]) ||
    String(lead?.primary_brochure_url || "").trim();
  const video = videoForProjectSlug(mediaSlug, lead);

  if (brochure && textPromisesBrochureWithoutUrl(t)) {
    const enriched = mediaSlug ? applyProjectAssetsToLead(lead, mediaSlug) : lead;
    const project = String(enriched?.primary_project_name || slugToDisplay(mediaSlug) || "project").trim();
    t = t
      .split("\n")
      .filter((line) => !/\b(brochure|pdf)\b/i.test(line) || /drive\.google\.com\/file\/d\//i.test(line))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    t += (t ? "\n\n" : "") + `Yeh lo ${project} ka brochure:\n${brochure}`;
  }

  if (brochure && wantsBrochure) {
    if (threadContainsBrochureUrl(threadNormStr, brochure)) {
      return buildBrochureResendReply(
        mediaSlug ? applyProjectAssetsToLead(lead, mediaSlug) : lead,
        mediaSlug,
        { alreadySent: true },
      );
    }
    if (threadContainsWrongBrochureForSlug(threadNormStr, mediaSlug)) {
      return buildBrochureResendReply(
        mediaSlug ? applyProjectAssetsToLead(lead, mediaSlug) : lead,
        mediaSlug,
        { alreadySent: false },
      );
    }
  }

  if (brochure && wantsBrochure && countDistinctBrochureUrls(t) <= 1) {
    if (/drive\.google\.com/i.test(t)) {
      t = replaceProtectedUrls(t, () => brochure);
    }
    if (!/https?:\/\/drive\.google\.com\/file\/d\//i.test(t)) {
      t += (t ? "\n\n" : "") + brochure;
    }
  }
  if (wantsVideo && mediaSlug) {
    for (const wrongUrl of allProjectYouTubeUrlsExcept(mediaSlug)) {
      t = t.replace(new RegExp(wrongUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "");
    }
    if (video) {
      t = t.replace(/https?:\/\/(?:youtu\.be\/|youtube\.com\/)[^\s)\]]+/gi, video);
      if (!/(?:youtu\.be\/|youtube\.com\/)/i.test(t)) {
        t += (t ? "\n\n" : "") + "🎥 " + video;
      }
    } else {
      t = stripYouTubeUrls(t);
      const fallback = buildVideoOrMapFallbackReply(lead, mediaSlug, threadNormStr);
      if (fallback) return fallback;
    }
  }
  return t;
}

text = stripLeadingPlannerMonologue(String(text || "").trim());

let lead = {};
try {
  lead = $("Enrich Reply Salesperson").first().json || {};
} catch (e) {}
try {
  const rb = $("Rule-Based Scoring Engine").first().json || {};
  lead = { ...rb, ...lead };
} catch (e2) {}
let threadNorm = "";
let threadMsgCount = 0;
try {
  const ft = $("Format Thread for Claude").first().json || {};
  threadNorm = String(ft.thread_transcript || "");
  threadMsgCount = Number(ft.thread_message_count || 0) || 0;
} catch (e) {
  /* node not in this execution */
}
lead = applyCustomerRequestedProjectFromInbound(lead, threadNorm);
const inboundEarly = parseInboundDisplay(lead?.message_body || lead?.message || "");
let handledOrganicGreeting = false;
if (isBareGreeting(inboundEarly)) {
  if (!threadSaysOngoingConversation(threadNorm, threadMsgCount)) {
    lead = {
      ...lead,
      primary_project_name: "",
      property_interest: "",
      project_interest: "",
      organic_greeting: true,
    };
    text = buildOrganicGreetingReply(lead);
    handledOrganicGreeting = true;
  }
}
if (isBrokerLead(lead)) {
  const brokerPick = resolveBrokerCatalogPick(inboundEarly, threadNorm);
  if (brokerPick) {
    lead = applyProjectAssetsToLead(lead, brokerPick);
    text = buildBrokerCatalogPickReply(lead, brokerPick);
  }
}
lead = alignLeadProjectWithReply(lead, text, threadNorm);
lead = alignLeadSalespersonWithThread(lead, text, threadNorm);
text = swapWrongSalespersonPhonesInText(text, lead);
const activeProjectSlug = inferActiveProjectSlug(text, threadNorm, lead);
text = stripMisalignedProjectMedia(text, lead, activeProjectSlug);
lead = activeProjectSlug ? applyProjectAssetsToLead(lead, activeProjectSlug) : lead;
text = stripBoilerplateReintro(text, lead, threadNorm, threadMsgCount);
if (wantsBudgetFitReply(inboundEarly)) {
  const budgetSlug = inferCustomerRequestedProjectSlug(inboundEarly, threadNorm, lead) || inferActiveProjectSlug(text, threadNorm, lead);
  lead = budgetSlug ? applyProjectAssetsToLead(lead, budgetSlug) : lead;
  text = buildBudgetFitReply(lead, threadNorm);
} else if (wantsSqftRequirementReply(inboundEarly)) {
  text = buildSqftRequirementReply(lead);
}
const suppressMetaEcho = isMetaBrokerLead(lead) || shouldSuppressMetaFormEchoAfterWelcome(lead, threadNorm, threadMsgCount);
if (suppressMetaEcho) {
  text = "";
} else if (shouldOverrideWithMetaFormEchoReply(lead, threadNorm, threadMsgCount)) {
  text = buildMetaFormEchoShortReply(lead);
} else if (shouldOverrideWithInvestmentCrossSell(lead, threadNorm, text)) {
  text = buildInvestmentCrossSellReply(lead);
}
text = fixBadSalutation(text, lead?.name);
if (!handledOrganicGreeting) {
  text = enforceFirstTouchVaaniIntro(text, lead, threadNorm, threadMsgCount);
  text = enforceProjectMedia(text, lead, threadNorm);
  text = enforceProjectLocation(text, lead);
}
const visitBundleTurn = isVisitDetailsBundleTurn(lead, threadNorm, text);
text = applyBrevityAndDedupe(text, lead, threadNorm, threadMsgCount);
text = fixBrokenUrls(text);
if (!handledOrganicGreeting) {
  text = ensureMapLinkPresent(text, lead, threadNorm);
}
if (visitBundleTurn) {
  text = enforceSiteVisitDetailsBundle(text, lead);
}
text = enforceProjectSalesperson(text, lead, threadNorm);
text = enforceCallIntentReply(text, lead);
if (wantsCallingTime(inboundEarly)) {
  text = buildCallingTimeReply(lead);
}
text = enforceSalespersonContactRequest(text, lead);
text = enforceNoPricePolicy(text, lead, threadNorm);
text = stripRepeatedHiOpener(text, lead, threadNorm, threadMsgCount);
const inboundDisplay = parseInboundDisplay(lead?.message_body || lead?.message || "");
if (!handledOrganicGreeting && !String(text || "").trim()) {
  text = buildMandatoryAssetReply(lead, threadNorm) || "";
}
if (!handledOrganicGreeting && (wantsPricingInquiry(inboundDisplay) || wantsPricingInquiryInThread(threadNorm))) {
  text = buildNoPriceReply(lead, threadNorm);
} else if (wantsMultipleBrochures(inboundDisplay, threadNorm)) {
  const neededBrochures = resolveMultiBrochureProjects(inboundDisplay, threadNorm).length;
  if (countDistinctBrochureUrls(text) < neededBrochures) {
    text = buildMultiBrochureBundle(lead, threadNorm) || text;
  }
} else if (wantsBrochureResend(inboundDisplay)) {
  const slug =
    inferCustomerRequestedProjectSlug(inboundDisplay, threadNorm, lead) ||
    inferActiveProjectSlug(text, threadNorm, lead);
  const enriched = slug ? applyProjectAssetsToLead(lead, slug) : lead;
  const brochure =
    (slug && ASSET_BROCHURES[slug]) || String(enriched?.primary_brochure_url || "").trim();
  if (brochure) {
    const alreadySent = threadContainsBrochureUrl(threadNorm, brochure);
    text = buildBrochureResendReply(enriched, slug, { alreadySent });
  }
}
if (!handledOrganicGreeting) {
  text = ensureMapLinkPresent(text, lead, threadNorm);
}
text = fixBrokenUrls(text);
text = polishWhatsAppLayout(text, lead);
text = stripLeakedReplacementPlaceholders(text);
if (!suppressMetaEcho && !String(text || "").trim() && shouldSuppressOutboundReply(lead, threadNorm)) {
  text = buildShortAcknowledgementReply(lead, threadNorm);
}
text = makeReplyNonRepeating(text, lead, threadNorm);
text = stripLeakedReplacementPlaceholders(text);
const suppressNewBroker = shouldSuppressNewBrokerLead(lead, threadNorm);
const suppressDuplicateInbound = shouldSuppressNearDuplicateInbound(lead, threadNorm);
const suppressSend = suppressMetaEcho || suppressNewBroker || suppressDuplicateInbound || !String(text || "").trim();
if (suppressSend) {
  text = "";
}
let merge = {};
try {
  merge = $("Merge Client Into Lead").first().json || {};
} catch (e) {
  merge = {};
}

let client = {};
try {
  const cr = $("Fetch Client Config 1").first().json;
  client = Array.isArray(cr) ? cr[0] || {} : cr || {};
} catch (e) {
  client = {};
}

const ext = $("Extract Phone Number").first().json || {};

const digitsOnly = (s) => String(s || "").replace(/\D/g, "");
let phone = digitsOnly(ext.phone || ext.clean_phone || lead.phone || merge.phone || "");
if (phone.length === 10 && /^[6-9]/.test(phone)) phone = "91" + phone;

const waPhoneId = String(client.whatsapp_phone_id || merge.wa_phone_id || lead.wa_phone_id || "")
  .trim()
  .replace(/[\r\n\t \u00a0]+/g, "");
const waToken = String(client.whatsapp_access_token || merge.wa_token || lead.wa_token || "")
  .replace(/[\r\n\t \u00a0]+/g, "")
  .trim();

return [{ json: { reply_text: text, suppress_send: suppressSend || !String(text || "").trim(), phone, wa_phone_id: waPhoneId, wa_token: waToken } }];
