#!/usr/bin/env python3
"""Shared JS snippets: lead display name + Vaani feminine Hindi voice fixes."""

from __future__ import annotations

VAANI_VOICE_HELPERS_JS = (
    "function toDisplayFirstName(raw){var n=String(raw||'').trim().replace(/\\s+/g,' ');"
    "if(!n)return'';var low=n.toLowerCase();"
    "if(/^(test|followup|follow-up|whatsapp lead|unknown|user|lead|na|n\\/a|there|customer|test user|test lead|demo|whatsapp)$/.test(low))return'';"
    "var first=n.split(/\\s+/)[0]||'';"
    "if(/^(test|followup|demo)$/i.test(first))return'';return first;} "
    "function fixVaaniHindiFeminine(text){var t=String(text||'');"
    "t=t.replace(/\\bsocha aapko touch karta hoon\\b/gi,'socha aapko touch karti hoon');"
    "t=t.replace(/\\btouch karta hoon\\b/gi,'touch karti hoon');"
    "t=t.replace(/\\bkarwa deta hoon\\b/gi,'karwa deti hoon');"
    "t=t.replace(/\\barrange karwa deta\\b/gi,'arrange karwa deti');"
    "t=t.replace(/\\bkar sakta hoon\\b/gi,'kar sakti hoon');"
    "t=t.replace(/\\bkar dunga\\b/gi,'kar dungi');"
    "t=t.replace(/\\bMaine aapke email par([^\\n]+?) bheja hai\\b/gi,'Maine aapke email par$1 bheji hai');"
    "t=t.replace(/\\bMaine aapko([^\\n]+?) bheja hai\\b/gi,'Maine aapko$1 bheji hai');"
    "return t;} "
    "function fixBadNameGreeting(text,rawName){var t=String(text||'').trim();"
    "var first=toDisplayFirstName(rawName);"
    "if(!first){"
    "t=t.replace(/^(hi|hey|hello|hii|namaste)([!,.\s]*)(followup|follow-up|test|demo|user|lead|customer)\s*[!,.]?\s*/i,'$1$2');"
    "return fixVaaniHindiFeminine(t);"
    "}"
    "var m=t.match(/^(hi|hey|hello|hii|namaste)([!,.\s]*)/i);"
    "if(m){var rest=t.slice(m[0].length);"
    "for(var i=0;i<3;i++){rest=rest.replace(new RegExp('^'+first+'[!,.\s]*','i'),'');"
    "rest=rest.replace(/^(?:mr|mrs|ms)\\.?\\s*\\S+[!,.\s]*/i,'');}"
    "t=m[1]+(m[2]||' ')+first+'! '+rest.replace(/^\\s+/,'');"
    "}else if(t){t='Hi '+first+'! '+t;}"
    "return fixVaaniHindiFeminine(t);} "
    "function ivvStripLeadingGreeting(text,rawName){var t=String(text||'').trim();if(!t)return t;"
    "var first=toDisplayFirstName(rawName);"
    "if(first){var esc=first.replace(/[.*+?^${}()|[\\]\\\\]/g,'\\\\$&');"
    "t=t.replace(new RegExp('^((?:hi|hey|hello|hii|namaste)[!,\\.\\\\s]*)+'+esc+'[!,\\.\\\\s]*','i'),'').trim();}"
    "t=t.replace(/^((?:hi|hey|hello|hii|namaste)[!,\\.\\s]*)+/i,'').trim();return t;} "
    "function ivvPrependVaaniIntro(body,rawName){var b=String(body||'').trim();if(!b)return b;"
    "if(/\\bvaani\\b/i.test(b))return b;"
    "if(b.length>80&&/\\bvaani\\b/i.test(b))return b;"
    "var who=toDisplayFirstName(rawName)||'there';"
    "var stripped=ivvStripLeadingGreeting(b,rawName);"
    "if(!stripped&&b.length>20)return b;"
    "b=stripped||b;"
    "var intro='Hi '+who+'! Main Vaani hoon, Sarthak Singapore Group se.';"
    "return b?intro+'\\n\\n'+b:intro;} "
    "function polishVaaniMessage(text,rawName){return fixBadNameGreeting(String(text||''),rawName);} "
)

VAANI_FOLLOWUP_PROMPT_RULES = (
    "\\n\\nVaani voice rules (mandatory): Vaani is a female advisor — use feminine Hindi/Hinglish "
    "when she speaks about herself (karti hoon, bheji, karungi, sakti hoon; never karta/bheja/sakta). "
    "Greet with the lead's real first name only if provided below and not a placeholder. "
    "Never use Mr./Mrs./Ms. Never greet with placeholder names like Followup, Test, or WhatsApp Lead — "
    "omit the name or say Hi there. "
    "When comparing or recommending properties: highlight only strengths and differentiators — "
    "never list cons, downsides, negatives, drawbacks, or ❌/minus points for any project."
)

VAANI_FOLLOWUP_TEMPLATE_JSON_RULES = (
    "\\n\\nOUTPUT FORMAT (mandatory): Return ONLY valid JSON — no markdown fences, no extra text: "
    '{\\"params\\":[\\"value1\\",\\"value2\\", ...]}. '
    "Vaani sends an approved WhatsApp template — params are variable values ONLY (not the full message). "
    "The template already includes the Hi greeting, closing lines, and signature. "
    "Never put the lead's name in params[1+] unless that variable is the name field. "
    "Never include price, rate, rupee amounts, lakh/crore figures, or per sq ft numbers in any param."
)
