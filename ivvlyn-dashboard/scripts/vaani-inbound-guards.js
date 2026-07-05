/**
 * Vaani inbound reply guards — Meta form echo, repeated greetings, call intent.
 * Kept in sync with parse-enhanced-reply-minimal.js (tested via test-vaani-inbound-guards.mjs).
 */

function toDisplayName(rawName) {
  const n = String(rawName || "").trim().replace(/\s+/g, " ");
  if (!n) return "";
  const low = n.toLowerCase();
  if (/^(test|followup|follow-up|whatsapp lead|unknown|user|lead|na|n\/a|there|customer|test user|test lead|demo|whatsapp)$/.test(low)) return "";
  const first = n.split(" ")[0] || "";
  if (/^(test|followup|demo)$/i.test(first)) return "";
  return first;
}

function threadSaysOngoingConversation(threadNorm, threadMsgCount) {
  const tn = String(threadNorm || "");
  const tmc = Number(threadMsgCount || 0) || 0;
  if (tmc >= 2) return true;
  if (/(^|\n)(Vaani|Team)\s*:/m.test(tn)) return true;
  const customerLines = (tn.match(/(^|\n)Customer\s*:/gm) || []).length;
  return customerLines >= 2;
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

function shouldApplyIntroStrip(lead, threadNorm, threadMsgCount) {
  const stage = String(lead?.stage || "new").toLowerCase();
  const brochure = !!(lead?.brochure_sent || lead?.alternate_brochure_sent);
  const crmSaysOngoing = stage !== "new" || brochure;
  return crmSaysOngoing || threadSaysOngoingConversation(threadNorm, threadMsgCount);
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
  if (/ssp ke active projects|kaunsa project|form receive ho gaya/.test(recent)) return true;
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

function looksLikeVaaniIntroOpen(t) {
  if (!/^(hi|hey|hello|hii|namaste)\b/i.test(t)) return false;
  const head = t.slice(0, 720);
  if (/\b(main\s+vaani|i\s*am\s*vaani|i['\u2019]m\s*vaani)\b/i.test(head)) return true;
  if (/\bsarthak\s+singapore\b/i.test(head)) return true;
  if (/\b18th\s+avenue\b|\bpadmanabh\b|\bbawadiya\b|\bgated\s+community\b/i.test(head)) return true;
  return false;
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

function formatSpPhone(digits) {
  const d = String(digits || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.length === 12 && d.startsWith("91")) {
    return "+91 " + d.slice(2, 7) + " " + d.slice(7);
  }
  if (d.length === 10) return "+91 " + d.slice(0, 5) + " " + d.slice(5);
  return "+" + d;
}

function wantsCallBack(inbound) {
  const s = String(inbound || "").trim();
  if (!s) return false;
  return /^\s*call\s*$/i.test(s) || /\b(call me|please call|callback|call back|mujhe call)\b/i.test(s);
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
  return `Bilkul! Hamare specialist ${name} aapko call karenge — ${phone}. Aap chahein to abhi bhi inhe call kar sakte hain.`;
}

/** Ok / Thanks / main dekh leta hu — deferrals only; Haa/Yes after a question still get a reply. */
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
  const low = s
    .toLowerCase()
    .replace(/[!.,?]/g, "")
    .replace(/\s+/g, " ")
    .trim();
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
  const low = String(inbound || "")
    .toLowerCase()
    .replace(/[!.,?]/g, "")
    .trim();
  if (!/^(haa|haan|ha|ji|yes|yeah|yep|ok|okay)$/.test(low)) return false;
  const recent = extractRecentAssistantBodies(threadNorm, 2).join("\n").toLowerCase();
  return /\?|chahiye\?|bhej du|batao|prefer karoge|dono ke liye|brochure|map|details/.test(recent);
}

const ASSET_BROCHURES = {
  "singapore-one-street": "https://drive.google.com/file/d/1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW/view?usp=sharing",
  "singapore-marina": "https://drive.google.com/file/d/1ktab6kgQSJqD2nFhlKThlQB6p-j7m5YN/view?usp=sharing",
  "singapore-miracle": "https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing",
  "oracle-city": "https://drive.google.com/file/d/1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM/view?usp=sharing",
  luxuria: "https://drive.google.com/file/d/121pY5WL62w4yphKQXbSDdYYi6Aib1m-U/view?usp=sharing",
};

const ASSET_MAPS = {
  "singapore-one-street": "https://maps.app.goo.gl/LIGSquarePlaceholder",
  "singapore-miracle": "https://maps.app.goo.gl/3eH1ySeSxVbbxaVp6",
  "oracle-city": "https://maps.app.goo.gl/hXJTLmqDvYa5aTEG9",
  luxuria: "https://maps.app.goo.gl/hXJTLmqDvYa5aTEG9",
};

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

const BROCHURE_DISPLAY_BY_SLUG = {
  "singapore-one-street": "Singapore One Street (LIG Square)",
  "singapore-marina": "Singapore Marina (Vijay Nagar)",
  "singapore-miracle": "Singapore Miracle (Navlakha)",
  "oracle-city": "Singapore Oracle City (Rau Bypass)",
  luxuria: "Luxuria",
};

function allCatalogBrochureProjects() {
  return Object.keys(ASSET_BROCHURES)
    .filter((slug) => ASSET_BROCHURES[slug])
    .map((slug) => ({
      slug,
      label: BROCHURE_DISPLAY_BY_SLUG[slug] || slug.replace(/-/g, " "),
      url: ASSET_BROCHURES[slug],
    }));
}

function wantsMultipleBrochures(inbound, threadNorm) {
  const hay = (String(inbound || "") + "\n" + String(threadNorm || "")).toLowerCase();
  if (wantsAllBrochures(hay)) return true;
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
  const urls = String(text || "").match(/https?:\/\/drive\.google\.com\/[^\s)\]]+/gi) || [];
  return new Set(urls.map((u) => u.replace(/\s/g, ""))).size;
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
  const low = inbound.toLowerCase();
  const threadLow = String(threadNorm || "").toLowerCase();
  const project = String(lead?.primary_project_name || "Singapore Miracle").trim();
  const brochure =
    String(lead?.primary_brochure_url || "").trim() ||
    ASSET_BROCHURES["singapore-miracle"];
  const mapLink = String(lead?.primary_map_link || lead?.primary_map_url || lead?.maps_link || "").trim();

  const multi = buildMultiBrochureBundle(lead, threadNorm);
  if (multi) return multi;

  if (/\blig\b|one\s*street|mahalaxmi/.test(low + " " + threadLow) && !/\bdono\b/.test(low)) {
    const osBrochure = ASSET_BROCHURES["singapore-one-street"];
    return `${who}, bilkul! Singapore One Street (LIG Square) ka brochure:\n${osBrochure}\n\nYahan 62 showrooms, 149 shops aur 171 offices hain — commercial ke liye bahut strong option hai. Koi specific size ya budget batayein?`;
  }

  if (isAffirmativeToRecentAsk(threadNorm, inbound)) {
    if (/commercial|one street|dono/.test(threadLow)) {
      const os = ASSET_BROCHURES["singapore-one-street"];
      const mir = ASSET_BROCHURES["singapore-miracle"];
      return `Perfect ${who}! 😊 Dono brochures:\n\n**Singapore One Street (LIG):**\n${os}\n\n**Singapore Miracle (Navlakha):**\n${mir}\n\nKoi sawaal ho toh batayein!`;
    }
    if (brochure) {
      return `Perfect ${who}! 😊 Yeh lo brochure:\n${brochure}\n\nKoi sawaal ho toh batayein!`;
    }
  }

  if (/\b(map|location|kahan|kidhar)\b/.test(low)) {
    let map = mapLink;
    if (!map) {
      const projHay = String(lead?.primary_project_name || "").toLowerCase() + " " + low + " " + threadLow;
      if (/oracle|rau bypass/.test(projHay)) map = ASSET_MAPS["oracle-city"];
      else if (/miracle|navlakha/.test(projHay)) map = ASSET_MAPS["singapore-miracle"];
      else if (/luxuria/.test(projHay)) map = ASSET_MAPS.luxuria;
      else map = ASSET_MAPS["singapore-miracle"];
    }
    if (map) {
      return `Bilkul ${who}! 📍 ${project}\n\n🗺️ Google Maps:\n${map}\n\nAur kuch chahiye toh batayein!`;
    }
  }

  if (/\b(brochure|broucer|broucher|details)\b/.test(low) && brochure) {
    return `Bilkul ${who}! 😊 Yeh lo ${project} ka brochure:\n${brochure}\n\nKoi sawaal ho toh batayein!`;
  }

  if (/\b(chahiye|details|batao|bataiye|lig)\b/.test(low)) {
    return `${who}, main yahan hoon! 😊 Aapko kaunsa project chahiye — Miracle (Navlakha), One Street (LIG commercial), ya koi aur? Brochure turant bhej dungi.`;
  }

  if (/\b(maam|meri bat)\b/.test(low)) {
    return `Hi ${who}! 😊 Haan bilkul, main yaad karti hoon. Bataiye aapko kis project ki details chahiye — main turant brochure aur saari info bhej deti hoon.`;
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
  return `${who}, investment ke liye SSP portfolio strong hai:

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

function isMetaBrokerLead(lead) {
  const src = String(lead?.primary_source || lead?.source || "").toLowerCase();
  const formKind = String(lead?.form_kind || lead?.extra?.form_kind || "").toLowerCase();
  const formId = String(lead?.form_id || lead?.extra?.form_id || "").trim();
  const slug = String(lead?.project_slug || lead?.primary_project?.name || "").toLowerCase();
  const project = String(lead?.primary_project_name || lead?.property_interest || "").toLowerCase();
  const isMeta = src.includes("meta_lead") || src.includes("lead_form");
  const isBroker =
    formKind === "brokers" ||
    formId === "1545979390490154" ||
    slug === "brokers-form" ||
    lead?.is_broker_lead === true ||
    /\bbrokers?\b|\bchannel\s+partner\b/.test(project);
  return isMeta && isBroker;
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
    .replace(/\b(hi|hello|hey|hii|namaste|ji|sir|mam|maam|bilkul|perfect|great|wonderful)\b/g, " ")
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
  return extractRecentAssistantBodies(threadNorm, 5).some((prev) => {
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

/** Apply meta-echo override + greeting/call guards (post-Claude safety net). */
function applyInboundReplyGuards(text, lead, threadNorm, threadMsgCount) {
  let out = String(text || "").trim();
  if (isMetaBrokerLead(lead)) {
    return "";
  }
  if (shouldSuppressMetaFormEchoAfterWelcome(lead, threadNorm, threadMsgCount)) {
    return "";
  }
  if (shouldOverrideWithMetaFormEchoReply(lead, threadNorm, threadMsgCount)) {
    out = buildMetaFormEchoShortReply(lead);
  } else if (shouldOverrideWithInvestmentCrossSell(lead, threadNorm, out)) {
    out = buildInvestmentCrossSellReply(lead);
  }
  out = enforceCallIntentReply(out, lead);
  out = stripRepeatedHiOpener(out, lead, threadNorm, threadMsgCount);
  if (!out.trim()) {
    const mandatory = buildMandatoryAssetReply(lead, threadNorm);
    if (mandatory) out = mandatory;
  }
  if (shouldSuppressOutboundReply(lead, threadNorm)) {
    if (isExplicitCustomerRequest(parseInboundDisplay(lead?.message_body || lead?.message))) {
      const mandatory = buildMandatoryAssetReply(lead, threadNorm);
      if (mandatory) return mandatory;
    }
    return buildShortAcknowledgementReply(lead, threadNorm);
  }
  if (recentAssistantPushedSiteVisit(threadNorm) && isSoftAcknowledgment(lead?.message_body || lead?.message)) {
    return buildShortAcknowledgementReply(lead, threadNorm);
  }
  return makeReplyNonRepeating(out, lead, threadNorm).trim();
}

module.exports = {
  toDisplayName,
  isMetaFormEchoMessage,
  isRealCustomerFollowUp,
  shouldOverrideWithMetaFormEchoReply,
  buildMetaFormEchoShortReply,
  welcomeAlreadySentInThread,
  shouldSuppressMetaFormEchoAfterWelcome,
  looksLikeVaaniIntroOpen,
  stripRepeatedHiOpener,
  enforceCallIntentReply,
  applyInboundReplyGuards,
  threadSaysOngoingConversation,
  isSoftAcknowledgment,
  isInvestmentIntent,
  shouldOverrideWithInvestmentCrossSell,
  buildInvestmentCrossSellReply,
  shouldSuppressOutboundReply,
  isMetaBrokerLead,
  buildShortAcknowledgementReply,
  makeReplyNonRepeating,
  isExplicitCustomerRequest,
  isAffirmativeToRecentAsk,
  buildMandatoryAssetReply,
  parseInboundDisplay,
  isDeferralAck,
  wantsMultipleBrochures,
  buildMultiBrochureBundle,
  countDistinctBrochureUrls,
};
