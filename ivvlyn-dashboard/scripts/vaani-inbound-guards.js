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

function shouldOverrideWithMetaFormEchoReply(lead, threadNorm, threadMsgCount) {
  const inbound = lead?.message_body || lead?.message || "";
  if (!isMetaFormEchoMessage(inbound, lead)) return false;
  if (isRealCustomerFollowUp(inbound)) return false;

  const src = String(lead?.primary_source || lead?.source || "").toLowerCase();
  if (threadSaysOngoingConversation(threadNorm, threadMsgCount)) return true;
  if (/(^|\n)(Vaani|Team)\s*:/m.test(String(threadNorm || ""))) return true;
  if (String(lead?.stage || "new").toLowerCase() !== "new") return true;
  if (src.includes("meta_lead_form")) return true;
  return false;
}

function buildMetaFormEchoShortReply(lead) {
  const who = toDisplayName(lead?.name) || "there";
  const proj = String(
    lead?.primary_project_name || lead?.property_interest || lead?.ad_project || "",
  ).trim();
  if (proj) {
    return `${who}, form receive ho gaya! ${proj} ke liye pricing, layout, ya site visit — kya pehle jaanna chahenge?`;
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

/** Apply meta-echo override + greeting/call guards (post-Claude safety net). */
function applyInboundReplyGuards(text, lead, threadNorm, threadMsgCount) {
  let out = String(text || "").trim();
  if (shouldOverrideWithMetaFormEchoReply(lead, threadNorm, threadMsgCount)) {
    out = buildMetaFormEchoShortReply(lead);
  }
  out = enforceCallIntentReply(out, lead);
  out = stripRepeatedHiOpener(out, lead, threadNorm, threadMsgCount);
  return out.trim();
}

module.exports = {
  toDisplayName,
  isMetaFormEchoMessage,
  isRealCustomerFollowUp,
  shouldOverrideWithMetaFormEchoReply,
  buildMetaFormEchoShortReply,
  looksLikeVaaniIntroOpen,
  stripRepeatedHiOpener,
  enforceCallIntentReply,
  applyInboundReplyGuards,
  threadSaysOngoingConversation,
};
