/**
 * n8n "Parse Enhanced Reply" — pass Claude output through; only extract text + WhatsApp routing fields.
 * Persona and tone come from clients.system_prompt (no overrides here).
 * Strips model "thinking" blocks and leading planner monologue if it leaks into a text block.
 * Kept in sync with parse-enhanced-reply-minimal.js (deploy uses minimal).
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

/** Same signals as Claude user message — CRM can lag; thread is authoritative in the same execution. */
function threadSaysOngoingConversation(threadNorm, threadMsgCount) {
  const tn = String(threadNorm || "");
  const tmc = Number(threadMsgCount || 0) || 0;
  if (tmc >= 2) return true;
  if (/(^|\n)(Vaani|Team)\s*:/m.test(tn)) return true;
  const customerLines = (tn.match(/(^|\n)Customer\s*:/gm) || []).length;
  return customerLines >= 2;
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

function enforceProjectSalesperson(text, lead) {
  let t = String(text || "").trim();
  const name = String(lead?.primary_salesperson_name || "").trim();
  const phone = String(lead?.primary_salesperson_phone || "").replace(/\D/g, "");
  if (!name || !phone) return t;
  const display = formatSpPhone(phone);
  const visitish = /\b(site visit|visit confirm|receive you|specialist|team member|sunday|monday|tuesday|wednesday|thursday|friday|saturday|\d+\s*pm|address and contact)\b/i.test(t);
  if (!visitish) return t;
  t = t.replace(/\+91\s*83195\s*55230/gi, display);
  t = t.replace(/83195\s*55230/gi, display.replace(/^\+91\s*/, ""));
  const tail = phone.slice(-10);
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
  } else {
    t += "\n\nOur specialist " + name + " will meet you at the site — " + display + ".";
  }
  return t;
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
text = stripBoilerplateReintro(text, lead, threadNorm, threadMsgCount);
text = fixBadSalutation(text, lead?.name);
text = enforceFirstTouchVaaniIntro(text, lead, threadNorm, threadMsgCount);
text = enforceProjectSalesperson(text, lead);
text = stripLeakedReplacementPlaceholders(text);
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

return [{ json: { reply_text: text, phone, wa_phone_id: waPhoneId, wa_token: waToken } }];
