#!/usr/bin/env python3
"""
Follow-up engine: WhatsApp + Email only (no SMS).

- Step 2 (24h): sms_urgent → whatsapp_urgent (repurpose SMS branch as WhatsApp)
- Step 4 (5d): after email send, also send WhatsApp nudge

Applied by deploy-natural-vaani-reply.py
"""

from __future__ import annotations

import copy
import importlib.util
import json
import re
import uuid
from pathlib import Path
from typing import Any

_vspec = importlib.util.spec_from_file_location(
    "vaani_voice_js", Path(__file__).resolve().parent / "vaani_voice_js.py"
)
_vmod = importlib.util.module_from_spec(_vspec)
assert _vspec.loader is not None
_vspec.loader.exec_module(_vmod)
VAANI_FOLLOWUP_PROMPT_RULES = _vmod.VAANI_FOLLOWUP_PROMPT_RULES
VAANI_FOLLOWUP_TEMPLATE_JSON_RULES = _vmod.VAANI_FOLLOWUP_TEMPLATE_JSON_RULES
VAANI_VOICE_HELPERS_JS = _vmod.VAANI_VOICE_HELPERS_JS
VOICE_MARKER = "[ivvlyn] vaani voice rules"

MARKER = "[ivvlyn] followup whatsapp only v2 template-params"
WA_COMPARISON_MARKER = "[ivvlyn] whatsapp comparison instead of email"
TIMING_MARKER = "[ivvlyn] followup timing fix"
TEMPLATES_READY_MARKER = "[ivvlyn] followup templates ready gate"
BROKER_FOLLOWUP_SKIP_MARKER = "[ivvlyn] skip broker form followups"
SKIP_NO_UPDATE_MARKER = "[ivvlyn] skip noop no update"
MERGE_CLIENT_MARKER = "[ivvlyn] merge client config fix v3-all-items"
SUPABASE_KEY_EXPR = "={{ $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY }}"
SUPABASE_AUTH_BEARER = "=Bearer {{ $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY }}"
READ_LEADS_URL = (
    "={{ $env.SUPABASE_URL }}/rest/v1/leads?select=*"
    "&client_id=eq.{{ encodeURIComponent(String($env.SSP_CLIENT_ID || '370d4053-be24-4368-8f8b-68d8d9da4b03')) }}"
    "&follow_up_step=gte.1&follow_up_step=lte.6"
    "&cold_locked=eq.false&follow_up_paused=eq.false&dnd=eq.false"
    "&status=not.in.(closed,lost)&mode=neq.human"
)

SKIP_WA_NOOP_NODES = (
    "NoOp - Skip WA Properties",
    "NoOp - Skip WA Urgent",
    "NoOp - Skip WA Social Proof",
    "NoOp - Skip WA Comparison",
    "NoOp - Skip WA Breakup",
)

FOLLOWUP_SEND_WA_NODES = (
    "Send WhatsApp - Properties",
    "Send WhatsApp - Social Proof",
    "Send WhatsApp - Breakup",
)

MERGE_CLIENT_INTO_LEAD_JS = (
    f"// {MERGE_CLIENT_MARKER}\n"
    "const calcItems = $('Smart Action Calculator').all();\n"
    "if (!calcItems.length) return [];\n"
    "const raw = $('Fetch Client Config 2').first().json || {};\n"
    "const client = Array.isArray(raw) ? (raw[0] || {}) : raw;\n"
    "const interaktKey = String($env.INTERAKT_API_KEY || '').trim();\n"
    "return calcItems.map((item) => {\n"
    "  const calc = item.json || {};\n"
    "  return { json: {\n"
    "    ...calc,\n"
    "    client,\n"
    "    wa_enabled: !!(client.whatsapp_enabled || interaktKey),\n"
    "    sms_enabled: client.sms_enabled || false,\n"
    "    ig_enabled: client.instagram_enabled || false,\n"
    "    fb_enabled: client.facebook_enabled || false,\n"
    "    msg91_key: client.msg91_auth_key || '',\n"
    "    wa_phone_id: client.whatsapp_phone_id || "
    "String($env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim(),\n"
    "    wa_token: client.whatsapp_access_token || "
    "String($env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim(),\n"
    "    salesperson: calc.primary_salesperson_phone || '',\n"
    "    primary_salesperson_name: calc.primary_salesperson_name || '',\n"
    "    primary_salesperson_phone: calc.primary_salesperson_phone || '',\n"
    "    system_prompt: client.system_prompt || ''\n"
    "  } };\n"
    "});"
)

USE_INTERAKT_JS = (
    "(function(){ "
    "var prov = String($env.MESSAGING_PROVIDER || 'auto').toLowerCase(); "
    "var iKey = String($env.INTERAKT_API_KEY || '').trim(); "
    "if (prov === 'meta') return false; "
    "if (prov === 'interakt') return !!iKey; "
    "return !!iKey; "
    "})()"
)

FOLLOWUP_WA_URL = (
    "={{ (function(){ "
    f"if ({USE_INTERAKT_JS}) return 'https://api.interakt.ai/v1/public/message/'; "
    "var id = String($('Merge Client Into Lead').item.json.wa_phone_id || '').trim(); "
    "if (!id) id = String($env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim(); "
    "return 'https://graph.facebook.com/v18.0/' + id + '/messages'; "
    "})() }}"
)

FOLLOWUP_WA_AUTH = (
    "={{ (function(){ "
    f"if ({USE_INTERAKT_JS}) return 'Basic ' + String($env.INTERAKT_API_KEY || '').trim().replace(/[\\r\\n\\t ]+/g, ''); "
    "var t = String($('Merge Client Into Lead').item.json.wa_token || '').trim(); "
    "if (!t) t = String($env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim(); "
    "return 'Bearer ' + t.replace(/[\\r\\n\\t \\u00a0]+/g, ''); "
    "})() }}"
)

FOLLOWUP_WA_BODY_FROM_CLAUDE = (
    "={{ (function(){ "
    + VAANI_VOICE_HELPERS_JS
    + f"var useInterakt = {USE_INTERAKT_JS}; "
    + "var lead = $('Route By Action').item.json || {}; "
    + "var msg = polishVaaniMessage(String($json.content && $json.content[0] && $json.content[0].text || '').trim(), lead.name); "
    + "if (!msg) throw new Error('followup_wa_missing_claude_text'); "
    + "var rawTo = String(lead.phone || '').trim(); "
    + "var digits = rawTo.replace(/\\D/g, ''); "
    + "if (digits.length === 10) digits = '91' + digits; "
    + "if (!digits) throw new Error('followup_wa_missing_phone'); "
    + "if (useInterakt) { "
    + "  var cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim(); "
    + "  if (!cc.startsWith('+')) cc = '+' + cc.replace(/\\D/g, ''); "
    + "  var local = digits; "
    + "  var ccDigits = cc.replace(/\\D/g, ''); "
    + "  if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length); "
    + "  return { countryCode: cc, phoneNumber: local, type: 'Text', data: { message: msg.substring(0, 4096) } }; "
    + "} "
    + "var inner = {}; inner.body = msg.substring(0, 4096); "
    + "var o = {}; o.messaging_product = 'whatsapp'; o.to = digits; o.type = 'text'; o.text = inner; "
    + "return o; "
    + "})() }}"
)

FOLLOWUP_WA_BODY_FROM_NUDGE = (
    "={{ (function(){ "
    + VAANI_VOICE_HELPERS_JS
    + f"var useInterakt = {USE_INTERAKT_JS}; "
    + "var lead = $('Route By Action').item.json || {}; "
    + "var msg = polishVaaniMessage(String($json.wa_nudge_text || '').trim(), lead.name); "
    + "if (!msg) throw new Error('email_wa_nudge_missing_text'); "
    + "var rawTo = String($json.phone || lead.phone || '').trim(); "
    + "var digits = rawTo.replace(/\\D/g, ''); "
    + "if (digits.length === 10) digits = '91' + digits; "
    + "if (!digits) throw new Error('email_wa_nudge_missing_phone'); "
    + "if (useInterakt) { "
    + "  var cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim(); "
    + "  if (!cc.startsWith('+')) cc = '+' + cc.replace(/\\D/g, ''); "
    + "  var local = digits; "
    + "  var ccDigits = cc.replace(/\\D/g, ''); "
    + "  if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length); "
    + "  return { countryCode: cc, phoneNumber: local, type: 'Text', data: { message: msg.substring(0, 4096) } }; "
    + "} "
    + "var inner = {}; inner.body = msg.substring(0, 4096); "
    + "var o = {}; o.messaging_product = 'whatsapp'; o.to = digits; o.type = 'text'; o.text = inner; "
    + "return o; "
    + "})() }}"
)

BUILD_EMAIL_WA_NUDGE_JS = (
    r"""function toDisplayFirstName(raw) {
  const n = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!n) return '';
  const low = n.toLowerCase();
  if (/^(test|followup|follow-up|whatsapp lead|unknown|user|lead|na|n\/a|there|customer|test user|test lead|demo|whatsapp)$/.test(low)) return '';
  const first = n.split(/\s+/)[0] || '';
  if (/^(test|followup|demo)$/i.test(first)) return '';
  return first;
}
const lead = $('Route By Action').first().json || {};
const email = $input.first().json || {};
const subject = String(email.email_subject || 'Property comparison').trim();
const first = toDisplayFirstName(lead.name);
const greet = first ? ('Hi ' + first + '! 👋') : 'Hi there! 👋';
const msg =
  greet + '\n\n' +
  'Maine aapke email par 3 projects ka detailed comparison bheji hai.\n' +
  'Subject: ' + subject + '\n\n' +
  'Agar inbox mein na dikhe to spam/promotions check karein. Reply karein agar call ya site visit chahiye.';
return [{ json: { ...email, wa_nudge_text: msg, phone: lead.phone || '' } }];
"""
)


def _claude_followup_messages_expr(task_prompt: str) -> str:
    """n8n-safe messages expression — no `/regex/` literals (break n8n expression parser)."""
    task_js = json.dumps(task_prompt)
    rules_js = json.dumps(VAANI_FOLLOWUP_PROMPT_RULES + VAANI_FOLLOWUP_TEMPLATE_JSON_RULES)
    return (
        "={{ (() => {\n"
        "const lead = $('Route By Action').item.json || {};\n"
        "var rawName = String(lead.name || '').trim();\n"
        "var low = rawName.toLowerCase();\n"
        "var displayName = 'there (omit placeholder names)';\n"
        "if (rawName && low !== 'test' && low !== 'followup' && low !== 'follow-up' && "
        "low !== 'whatsapp lead' && low !== 'unknown' && low !== 'lead' && low !== 'demo' && "
        "low !== 'customer' && low !== 'whatsapp') {\n"
        "  var sp = rawName.indexOf(' ');\n"
        "  displayName = sp > 0 ? rawName.slice(0, sp) : rawName;\n"
        "}\n"
        f"var task = {task_js};\n"
        f"var rules = {rules_js};\n"
        "var prompt = 'FOLLOW-UP CONTEXT:\\nLead first name: ' + displayName\n"
        "  + '\\nInterest: ' + String(lead.bhk_preference || 'property')\n"
        "  + ' in ' + String(lead.location_preference || '')\n"
        "  + '\\nBudget: ' + String(lead.budget || 'flexible')\n"
        "  + '\\nFollow-up step: ' + String(lead.follow_up_step)\n"
        "  + '\\nScore: ' + String(lead.new_score)\n"
        "  + '\\n\\n' + task + rules;\n"
        'return [{\"role\":\"user\",\"content\":prompt}];\n'
        "})() }}"
    )


CLAUDE_WA_URGENT_PROMPT = _claude_followup_messages_expr(
    "Fill template ssp_followup_urgent (3 params). "
    "params[0]=lead first name or 'there'. "
    "params[1]=project display name (e.g. Singapore Marina). "
    "params[2]=one urgency sentence (limited units, high demand, or booking window) — 15-30 words. "
    "Never mention price, rate, or rupee amounts."
)

CLAUDE_PROPERTIES_PROMPT = _claude_followup_messages_expr(
    "Fill template ssp_followup_properties (2 params). "
    "params[0]=lead first name or 'there'. "
    "params[1]=middle paragraph ONLY (fits after 'Hope you are doing well.'): mention 2 specific "
    "matching properties with brief details, light urgency, 50-90 words. No greeting or sign-off."
)

CLAUDE_SOCIAL_PROOF_PROMPT = _claude_followup_messages_expr(
    "Fill template ssp_followup_social (2 params). "
    "params[0]=lead first name or 'there'. "
    "params[1]=one success story paragraph with relatable client testimonial — 40-80 words. "
    "No greeting or sign-off."
)

CLAUDE_BREAKUP_PROMPT = _claude_followup_messages_expr(
    "Fill template ssp_followup_breakup (3 params). "
    "params[0]=lead first name or 'there'. "
    "params[1]=one warm understanding sentence (zero pressure, they may be busy). "
    "params[2]=project or area name to explore later. No greeting or sign-off."
)

CLAUDE_COMPARISON_WA_JSON_BODY = (
    "={{ JSON.stringify((() => {\n"
    "const lead = $('Route By Action').item.json || {};\n"
    "var rawName = String(lead.name || '').trim();\n"
    "var low = rawName.toLowerCase();\n"
    "var displayName = 'there (omit placeholder names)';\n"
    "if (rawName && low !== 'test' && low !== 'followup' && low !== 'follow-up' && "
    "low !== 'whatsapp lead' && low !== 'unknown' && low !== 'lead' && low !== 'demo' && "
    "low !== 'customer' && low !== 'whatsapp') {\n"
    "  var sp = rawName.indexOf(' ');\n"
    "  displayName = sp > 0 ? rawName.slice(0, sp) : rawName;\n"
    "}\n"
    f"var rules = {json.dumps(VAANI_FOLLOWUP_PROMPT_RULES + VAANI_FOLLOWUP_TEMPLATE_JSON_RULES)};\n"
    "var task = 'Fill template ssp_followup_comparison (2 params). "
    "params[0]=lead first name or there. "
    "params[1]=WhatsApp 3-property comparison body ONLY (template supplies Hi and closing): "
    "for each property include name, location, BHK/size, 3-4 positive highlights "
    "(unique per project), lifestyle and investment appeal. No cons or negatives. "
    "Never mention price, rate, rupee amounts, lakh, crore, or per sq ft numbers. "
    "WhatsApp-friendly short lines, *bold* property names. 280-380 words. "
    "End with CTA to reply for site visit or call.';\n"
    "var prompt = 'FOLLOW-UP CONTEXT:\\nLead first name: ' + displayName\n"
    "  + '\\nInterest: ' + String(lead.bhk_preference || 'property')\n"
    "  + ' in ' + String(lead.location_preference || '')\n"
    "  + '\\nBudget: ' + String(lead.budget || 'flexible')\n"
    "  + '\\nFollow-up step: ' + String(lead.follow_up_step)\n"
    "  + '\\nScore: ' + String(lead.new_score)\n"
    "  + '\\n\\n' + task + rules;\n"
    "return {\n"
    "  model: 'claude-haiku-4-5-20251001',\n"
    "  max_tokens: 900,\n"
    "  system: String(lead.system_prompt || ''),\n"
    "  messages: [{ role: 'user', content: prompt }],\n"
    "};\n"
    "})()) }}"
)

SMS_TO_WA_RENAMES = {
    "SMS Enabled Check": "WA Enabled Check - Urgent",
    "Claude - SMS Urgent": "Claude - WhatsApp Urgent",
    "Send SMS - Urgent": "Send WhatsApp - Urgent",
    "Update Lead - SMS": "Update Lead - Urgent",
    "Prepare Log - SMS": "Prepare Log - Urgent",
    "Track Credit - SMS": "Track Credit - Urgent",
    "Log to Supabase - SMS": "Log to Supabase - Urgent",
    "Check Notify Owner - SMS": "Check Notify Owner - Urgent",
    "Notify Salesperson - SMS": "Notify Salesperson - Urgent",
    "NoOp - Skip SMS": "NoOp - Skip WA Urgent",
}


def _rename_node(w: dict, old: str, new: str) -> None:
    if old == new:
        return
    for n in w.get("nodes", []):
        if n.get("name") == old:
            n["name"] = new
    con = w.get("connections") or {}
    if old in con:
        con[new] = con.pop(old)
    for _src, branches in con.items():
        if not isinstance(branches, dict):
            continue
        for main in branches.get("main") or []:
            if not isinstance(main, list):
                continue
            for edge in main:
                if isinstance(edge, dict) and edge.get("node") == old:
                    edge["node"] = new


def _nodes_named(w: dict, name: str) -> list[dict]:
    return [n for n in w.get("nodes", []) if n.get("name") == name]


def _dedupe_smart_action_skip_guard(c: str) -> str:
    """Remove duplicate skip/template-ready blocks from Smart Action Calculator."""
    import re

    patterns = [
        re.compile(
            r"\n  // \[ivvlyn\] followup timing fix\n"
            r"  // \[ivvlyn\] followup templates ready gate\n"
            r"(?:  // \[ivvlyn\] skip broker form followups\n"
            r"  function isBrokerFormFollowUpLead\(row\) \{[\s\S]*?"
            r"  \}\n)?"
            r"  const templatesFlag = String\(\$env\.SSP_FOLLOWUP_TEMPLATES_READY \|\| ''\)\.trim\(\)\.toLowerCase\(\);\n"
            r"  const hasInterakt = !!String\(\$env\.INTERAKT_API_KEY \|\| ''\)\.trim\(\);\n"
            r"  const followupTemplatesReady =\n"
            r"    templatesFlag === 'true' \|\| \(templatesFlag !== 'false' && hasInterakt\);\n"
            r"  const paused = item\.json\.follow_up_paused[\s\S]*?"
            r"    continue;\n"
            r"  \}\n\n?",
            re.MULTILINE,
        ),
        re.compile(
            r"\n  // \[ivvlyn\] followup timing fix\n"
            r"(?:  // \[ivvlyn\] followup templates ready gate\n)?"
            r"  const followupTemplatesReady[\s\S]*?"
            r"    continue;\n"
            r"  \}\n",
            re.MULTILINE,
        ),
        re.compile(
            r"\n  // \[ivvlyn\] followup timing fix\n"
            r"  const paused = item\.json\.follow_up_paused[\s\S]*?"
            r"    continue;\n"
            r"  \}\n\n",
            re.MULTILINE,
        ),
    ]
    for pat in patterns:
        c = pat.sub("", c)
    template_guard = re.compile(
        r"\n  const templatesFlag = String\(\$env\.SSP_FOLLOWUP_TEMPLATES_READY \|\| ''\)\.trim\(\)\.toLowerCase\(\);\n"
        r"  const hasInterakt = !!String\(\$env\.INTERAKT_API_KEY \|\| ''\)\.trim\(\);\n"
        r"  const followupTemplatesReady =\n"
        r"    templatesFlag === 'true' \|\| \(templatesFlag !== 'false' && hasInterakt\);\n"
        r"  const paused = item\.json\.follow_up_paused[\s\S]*?"
        r"    continue;\n"
        r"  \}\n\n?",
        re.MULTILINE,
    )
    if template_guard.search(c):
        c = template_guard.sub("\n", c)
    return c


def _patch_smart_action_calculator(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Smart Action Calculator":
            continue
        c = n.setdefault("parameters", {}).get("jsCode")
        if not isinstance(c, str):
            raise SystemExit("Smart Action Calculator: missing jsCode")
        c = _dedupe_smart_action_skip_guard(c)
        if (
            BROKER_FOLLOWUP_SKIP_MARKER in c
            and TEMPLATES_READY_MARKER in c
            and "whatsapp_urgent" in c
            and c.count("const templatesFlag =") == 1
            and c.count("const followupTemplatesReady =") == 1
            and c.count("const paused =") <= 1
        ):
            n["parameters"]["jsCode"] = c
            return
        if "sms_urgent" in c:
            c = c.replace(
                "actionNeeded = 'sms_urgent';",
                f"actionNeeded = 'whatsapp_urgent'; // {MARKER}",
            )
        c = c.replace(
            "const lastContact = new Date(item.json.last_contact || item.json.created_at);",
            "const lastContactRaw =\n"
            "    item.json.last_contact_at ||\n"
            "    item.json.last_contact ||\n"
            "    item.json.last_reply_at ||\n"
            "    item.json.created_at;\n"
            f"  const lastContact = new Date(lastContactRaw); // {TIMING_MARKER}",
        )
        skip_guard = (
            f"  // {TIMING_MARKER}\n"
            f"  // {TEMPLATES_READY_MARKER}\n"
            f"  // {BROKER_FOLLOWUP_SKIP_MARKER}\n"
            "  function isBrokerFormFollowUpLead(row) {\n"
            "    const kind = String(row.form_kind || '').toLowerCase();\n"
            "    const fid = String(row.form_id || '').trim();\n"
            "    const slug = String(row.project_slug || '').toLowerCase();\n"
            "    const proj = String(row.primary_project_name || row.property_interest || '').toLowerCase();\n"
            "    const src = String(row.primary_source || row.sources || '').toLowerCase();\n"
            "    if (kind === 'brokers' || fid === '1545979390490154' || slug === 'brokers-form') return true;\n"
            "    if (row.is_broker_lead === true) return true;\n"
            "    if (/\\bbrokers?\\s*form\\b/.test(proj)) return true;\n"
            "    if (src.includes('brokers-form') || src.includes('1545979390490154')) return true;\n"
            "    return false;\n"
            "  }\n"
            "  if (isBrokerFormFollowUpLead(item.json)) {\n"
            "    item.json.action_needed = 'none';\n"
            "    item.json.new_score = score;\n"
            "    item.json.new_status = oldStatus || item.json.status;\n"
            "    item.json.new_step = step;\n"
            "    item.json.old_status = oldStatus;\n"
            "    item.json.notify_owner = false;\n"
            "    item.json.set_cold_locked = false;\n"
            "    continue;\n"
            "  }\n"
            "  const templatesFlag = String($env.SSP_FOLLOWUP_TEMPLATES_READY || '').trim().toLowerCase();\n"
            "  const hasInterakt = !!String($env.INTERAKT_API_KEY || '').trim();\n"
            "  const followupTemplatesReady =\n"
            "    templatesFlag === 'true' || (templatesFlag !== 'false' && hasInterakt);\n"
            "  const paused = item.json.follow_up_paused === true || "
            "String(item.json.follow_up_paused).toLowerCase() === 'true';\n"
            "  const coldLocked = item.json.cold_locked === true || "
            "String(item.json.cold_locked).toLowerCase() === 'true';\n"
            "  const dnd = item.json.dnd === true || "
            "String(item.json.dnd).toLowerCase() === 'true';\n"
            "  const humanMode = String(item.json.mode || '').toLowerCase() === 'human';\n"
            "  if (!followupTemplatesReady || paused || coldLocked || dnd || humanMode || step === 0 || step >= 7) {\n"
            "    item.json.action_needed = 'none';\n"
            "    item.json.new_score = score;\n"
            "    item.json.new_status = oldStatus || item.json.status;\n"
            "    item.json.new_step = step;\n"
            "    item.json.old_status = oldStatus;\n"
            "    item.json.notify_owner = false;\n"
            "    item.json.set_cold_locked = false;\n"
            "    continue;\n"
            "  }\n\n"
        )
        c = c.replace(
            "  let actionNeeded = 'none';\n  let newStep = step;\n",
            "  let actionNeeded = 'none';\n  let newStep = step;\n\n" + skip_guard,
        )
        n["parameters"]["jsCode"] = c
        return
    raise SystemExit("Smart Action Calculator node not found")


def _patch_read_leads_supabase(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Read Leads - Supabase":
            continue
        p = n.setdefault("parameters", {})
        p["url"] = READ_LEADS_URL
        for h in p.get("headerParameters", {}).get("parameters") or []:
            if h.get("name") in ("apikey", "Authorization"):
                if h["name"] == "apikey":
                    h["value"] = SUPABASE_KEY_EXPR
                else:
                    h["value"] = SUPABASE_AUTH_BEARER
        return
    raise SystemExit("Read Leads - Supabase node not found")


def _patch_supabase_auth_headers(w: dict) -> None:
    """Allow n8n env to use either SUPABASE_SERVICE_KEY or SUPABASE_SERVICE_ROLE_KEY."""
    for n in w.get("nodes", []):
        if n.get("type") != "n8n-nodes-base.httpRequest":
            continue
        p = n.get("parameters") or {}
        url = str(p.get("url") or "")
        if "/rest/v1/" not in url:
            continue
        for h in p.get("headerParameters", {}).get("parameters") or []:
            if h.get("name") == "apikey" and h.get("value") == "={{ $env.SUPABASE_SERVICE_KEY }}":
                h["value"] = SUPABASE_KEY_EXPR
            if (
                h.get("name") == "Authorization"
                and h.get("value") == "=Bearer {{ $env.SUPABASE_SERVICE_KEY }}"
            ):
                h["value"] = SUPABASE_AUTH_BEARER


def _patch_persist_last_contact(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Persist Lead - Supabase":
            continue
        jb = n.get("parameters", {}).get("jsonBody")
        if not isinstance(jb, str) or TIMING_MARKER in jb:
            return
        if "last_contact_at" in jb:
            return
        jb = jb.replace(
            "  created_at: $json.created_at,\n",
            f"  created_at: $json.created_at,\n  last_contact_at: $now.toISO(), // {TIMING_MARKER}\n",
        )
        n["parameters"]["jsonBody"] = jb
        return


def _patch_welcome_last_contact(w: dict) -> None:
    if any(n.get("name") == "Update Lead - Welcome Contact" for n in w.get("nodes", [])):
        return
    send = next((n for n in w.get("nodes", []) if n.get("name") == "Send WhatsApp to Lead"), None)
    if not send:
        return
    sx, sy = send.get("position") or [0, 0]
    node_id = str(uuid.uuid4())
    w.setdefault("nodes", []).append(
        {
            "parameters": {
                "method": "PATCH",
                "url": (
                    "={{ $env.SUPABASE_URL }}/rest/v1/leads?id=eq."
                    "{{ $('Persist Lead - Supabase').first().json.id }}"
                ),
                "sendHeaders": True,
                "headerParameters": {
                    "parameters": [
                        {"name": "apikey", "value": SUPABASE_KEY_EXPR},
                        {
                            "name": "Authorization",
                            "value": SUPABASE_AUTH_BEARER,
                        },
                        {"name": "Content-Type", "value": "application/json"},
                        {"name": "Prefer", "value": "return=representation"},
                    ]
                },
                "sendBody": True,
                "specifyBody": "json",
                "jsonBody": (
                    "={{ {\n"
                    "  \"last_contact_at\": $now.toISO(),\n"
                    "  \"follow_up_step\": 1\n"
                    "} }}"
                ),
                "options": {},
            },
            "id": node_id,
            "name": "Update Lead - Welcome Contact",
            "type": "n8n-nodes-base.httpRequest",
            "typeVersion": 4.4,
            "position": [sx + 220, sy + 120],
            "onError": "continueRegularOutput",
        }
    )
    con = w.setdefault("connections", {})
    swa = con.setdefault("Send WhatsApp to Lead", {}).setdefault("main", [[]])[0]
    targets = {(x.get("node"), x.get("index")) for x in swa if isinstance(x, dict)}
    if ("Update Lead - Welcome Contact", 0) not in targets:
        swa.append({"node": "Update Lead - Welcome Contact", "type": "main", "index": 0})


def _patch_merge_client_into_lead(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Merge Client Into Lead":
            continue
        c = n.setdefault("parameters", {}).get("jsCode")
        if not isinstance(c, str):
            raise SystemExit("Merge Client Into Lead: missing jsCode")
        if MERGE_CLIENT_MARKER in c:
            return
        n["parameters"]["jsCode"] = MERGE_CLIENT_INTO_LEAD_JS
        return
    raise SystemExit("Merge Client Into Lead node not found")


def _patch_skip_noop_no_update(w: dict) -> None:
    """Skipped WhatsApp sends must not advance follow_up_step."""
    con = w.setdefault("connections", {})
    for name in SKIP_WA_NOOP_NODES:
        con[name] = {"main": [[]]}


def _patch_followup_send_wa_nodes(w: dict) -> None:
    for name in FOLLOWUP_SEND_WA_NODES:
        for n in _nodes_named(w, name):
            p = n.setdefault("parameters", {})
            p["method"] = "POST"
            p["url"] = FOLLOWUP_WA_URL
            p["authentication"] = "none"
            p["sendQuery"] = False
            p["sendBody"] = True
            p["specifyBody"] = "json"
            p["jsonBody"] = FOLLOWUP_WA_BODY_FROM_CLAUDE
            hdrs = p.setdefault("headerParameters", {}).setdefault("parameters", [])
            found_ct = found_auth = False
            for h in hdrs:
                if not isinstance(h, dict):
                    continue
                if h.get("name") == "Content-Type":
                    h["value"] = "application/json"
                    found_ct = True
                if h.get("name") == "Authorization":
                    h["value"] = FOLLOWUP_WA_AUTH
                    found_auth = True
            if not found_ct:
                hdrs.append({"name": "Content-Type", "value": "application/json"})
            if not found_auth:
                hdrs.insert(0, {"name": "Authorization", "value": FOLLOWUP_WA_AUTH})
            n.pop("onError", None)


def _patch_route_by_action(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Route By Action":
            continue
        rules = (n.get("parameters") or {}).get("rules") or {}
        values = rules.get("values") or []
        for rule in values:
            conds = (rule.get("conditions") or {}).get("conditions") or []
            for cond in conds:
                if cond.get("rightValue") == "sms_urgent":
                    cond["rightValue"] = "whatsapp_urgent"
            if rule.get("outputKey") == "sms_urgent":
                rule["outputKey"] = "whatsapp_urgent"
        return
    raise SystemExit("Route By Action node not found")


def _patch_wa_enabled_check_urgent(w: dict) -> None:
    name = SMS_TO_WA_RENAMES["SMS Enabled Check"]
    for n in _nodes_named(w, name):
        p = n.setdefault("parameters", {})
        p["conditions"] = {
            "options": {
                "caseSensitive": False,
                "leftValue": "",
                "typeValidation": "loose",
                "version": 1,
            },
            "conditions": [
                {
                    "id": "id-1",
                    "leftValue": "={{ $json.wa_enabled }}",
                    "operator": {"type": "boolean", "operation": "true"},
                }
            ],
            "combinator": "and",
        }


def _patch_claude_whatsapp_urgent(w: dict) -> None:
    name = SMS_TO_WA_RENAMES["Claude - SMS Urgent"]
    for n in _nodes_named(w, name):
        params = (n.get("parameters") or {}).get("bodyParameters") or {}
        for bp in params.get("parameters") or []:
            if bp.get("name") == "messages":
                bp["value"] = CLAUDE_WA_URGENT_PROMPT


def _patch_followup_claude_prompts(w: dict) -> None:
    """Set valid n8n expressions on follow-up Claude nodes (avoid broken string surgery)."""
    node_exprs = {
        "Claude - Properties Message": CLAUDE_PROPERTIES_PROMPT,
        "Claude - Social Proof": CLAUDE_SOCIAL_PROOF_PROMPT,
        "Claude - Breakup Message": CLAUDE_BREAKUP_PROMPT,
    }
    for n in w.get("nodes", []):
        name = n.get("name")
        if name not in node_exprs:
            continue
        params = (n.get("parameters") or {}).get("bodyParameters", {}).get("parameters") or []
        for bp in params:
            if bp.get("name") != "messages":
                continue
            bp["value"] = node_exprs[name]
            break


def _patch_send_whatsapp_urgent(w: dict) -> None:
    name = SMS_TO_WA_RENAMES["Send SMS - Urgent"]
    for n in _nodes_named(w, name):
        p = n.setdefault("parameters", {})
        p["method"] = "POST"
        p["url"] = FOLLOWUP_WA_URL
        p["authentication"] = "none"
        p["sendQuery"] = False
        p["sendBody"] = True
        p["specifyBody"] = "json"
        p["jsonBody"] = FOLLOWUP_WA_BODY_FROM_CLAUDE
        hdrs = p.setdefault("headerParameters", {}).setdefault("parameters", [])
        found_ct = found_auth = False
        for h in hdrs:
            if not isinstance(h, dict):
                continue
            if h.get("name") == "Content-Type":
                h["value"] = "application/json"
                found_ct = True
            if h.get("name") == "Authorization":
                h["value"] = FOLLOWUP_WA_AUTH
                found_auth = True
        if not found_ct:
            hdrs.append({"name": "Content-Type", "value": "application/json"})
        if not found_auth:
            hdrs.insert(0, {"name": "Authorization", "value": FOLLOWUP_WA_AUTH})
        n.pop("onError", None)


def _patch_prepare_log_urgent(w: dict) -> None:
    name = SMS_TO_WA_RENAMES["Prepare Log - SMS"]
    for n in _nodes_named(w, name):
        assigns = (
            n.setdefault("parameters", {})
            .setdefault("assignments", {})
            .setdefault("assignments", [])
        )
        for a in assigns:
            if a.get("name") == "channel":
                a["value"] = "whatsapp"
            if a.get("name") == "message_summary":
                a["value"] = "Urgent WhatsApp follow-up sent"


def _patch_track_credit_urgent(w: dict) -> None:
    name = SMS_TO_WA_RENAMES["Track Credit - SMS"]
    for n in _nodes_named(w, name):
        jb = n.get("parameters", {}).get("jsonBody")
        if isinstance(jb, str):
            n["parameters"]["jsonBody"] = jb.replace('"channel": "sms"', '"channel": "whatsapp"')


def _patch_log_supabase_urgent(w: dict) -> None:
    old_prep = SMS_TO_WA_RENAMES["Prepare Log - SMS"]
    for n in _nodes_named(w, SMS_TO_WA_RENAMES["Log to Supabase - SMS"]):
        jb = n.get("parameters", {}).get("jsonBody")
        if isinstance(jb, str):
            jb = jb.replace("Prepare Log - SMS", old_prep)
            jb = jb.replace('"type": "sms_urgent"', '"type": "whatsapp_urgent"')
            jb = jb.replace('"channel": "sms"', '"channel": "whatsapp"')
            n["parameters"]["jsonBody"] = jb


def _patch_notify_salesperson_urgent(w: dict) -> None:
    for n in _nodes_named(w, SMS_TO_WA_RENAMES["Notify Salesperson - SMS"]):
        jb = n.get("parameters", {}).get("jsonBody")
        if isinstance(jb, str):
            n["parameters"]["jsonBody"] = jb.replace("Urgent SMS sent", "Urgent WhatsApp sent")


def _patch_whatsapp_comparison_timing(w: dict) -> None:
    """Step 4: send 3-property comparison on WhatsApp (no email)."""
    step4_block = (
        "  } else if (step === 4 && hoursSinceLast >= 120) {\n"
        f"    actionNeeded = 'whatsapp_comparison'; // {WA_COMPARISON_MARKER}\n"
        "    newStep = 5;\n"
    )
    for n in w.get("nodes", []):
        if n.get("name") != "Smart Action Calculator":
            continue
        c = n.setdefault("parameters", {}).get("jsCode")
        if not isinstance(c, str):
            raise SystemExit("Smart Action Calculator: missing jsCode")
        if (
            WA_COMPARISON_MARKER in c
            and "step === 4 && hoursSinceLast >= 120" in c
            and "newStep = 5;\n  } else if (step === 5" in c
        ):
            return

        c = re.sub(
            r"newStep = 5;\s*// \[ivvlyn\] skip email followup",
            "newStep = 4;",
            c,
        )
        c = re.sub(
            r"\} else if \(step === 4\) \{\s*// \[ivvlyn\] skip email followup[^\}]*\}\s*",
            "",
            c,
            flags=re.DOTALL,
        )
        c = re.sub(
            r"(actionNeeded = 'whatsapp_social_proof';\s*newStep = 4;)\s*(else if \(step === 5)",
            r"\1\n  } \2",
            c,
        )
        c = c.replace(
            "    actionNeeded = 'email_comparison';\n",
            f"    actionNeeded = 'whatsapp_comparison'; // {WA_COMPARISON_MARKER}\n",
        )
        if "step === 4 && hoursSinceLast >= 120" in c:
            c = re.sub(
                r"\} else if \(step === 4 && hoursSinceLast >= 120\) \{[^\}]+\}",
                step4_block.rstrip() + "\n  }",
                c,
                count=1,
            )
        else:
            for old, new in (
                (
                    "    actionNeeded = 'whatsapp_social_proof';\n    newStep = 4;\n  } else if (step === 5",
                    "    actionNeeded = 'whatsapp_social_proof';\n    newStep = 4;\n"
                    + step4_block
                    + "  } else if (step === 5",
                ),
                (
                    "    actionNeeded = 'whatsapp_social_proof';\n    newStep = 4;\n  else if (step === 5",
                    "    actionNeeded = 'whatsapp_social_proof';\n    newStep = 4;\n"
                    + step4_block
                    + "  } else if (step === 5",
                ),
            ):
                if old in c:
                    c = c.replace(old, new, 1)
                    break
        n["parameters"]["jsCode"] = c
        return
    raise SystemExit("Smart Action Calculator node not found")


def _patch_route_whatsapp_comparison(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Route By Action":
            continue
        rules = (n.get("parameters") or {}).get("rules") or {}
        for rule in rules.get("values") or []:
            conds = (rule.get("conditions") or {}).get("conditions") or []
            for cond in conds:
                if cond.get("rightValue") == "email_comparison":
                    cond["rightValue"] = "whatsapp_comparison"
            if rule.get("outputKey") == "email_comparison":
                rule["outputKey"] = "whatsapp_comparison"
        break
    else:
        raise SystemExit("Route By Action node not found")

    con = w.setdefault("connections", {})
    rb = con.get("Route By Action", {}).get("main") or []
    if len(rb) > 3:
        rb[3] = [{"node": "WA Enabled Check - Comparison", "type": "main", "index": 0}]


def _ensure_wa_comparison_nodes(w: dict) -> None:
    if _nodes_named(w, "WA Enabled Check - Comparison"):
        return
    claude = _nodes_named(w, "Claude - Email Comparison")
    if not claude:
        raise SystemExit("Claude - Email Comparison node not found")
    cx, cy = claude[0].get("position") or [672, 4336]
    soc = _nodes_named(w, "WA Enabled Check - Social Proof")
    soc_params = copy.deepcopy(soc[0].get("parameters")) if soc else {
        "conditions": {
            "options": {"caseSensitive": False, "leftValue": "", "typeValidation": "loose", "version": 1},
            "conditions": [
                {
                    "id": "id-1",
                    "leftValue": "={{ $json.wa_enabled }}",
                    "operator": {"type": "boolean", "operation": "true"},
                }
            ],
            "combinator": "and",
        },
        "options": {},
    }
    w.setdefault("nodes", []).extend(
        [
            {
                "parameters": soc_params,
                "id": str(uuid.uuid4()),
                "name": "WA Enabled Check - Comparison",
                "type": "n8n-nodes-base.if",
                "typeVersion": 2.3,
                "position": [cx - 220, cy],
            },
            {
                "parameters": {},
                "id": str(uuid.uuid4()),
                "name": "NoOp - Skip WA Comparison",
                "type": "n8n-nodes-base.noOp",
                "typeVersion": 1,
                "position": [cx - 220, cy + 160],
            },
        ]
    )


def _patch_comparison_branch_wiring(w: dict) -> None:
    _ensure_wa_comparison_nodes(w)
    _ensure_email_wa_nudge_nodes(w)
    con = w.setdefault("connections", {})
    gate = "Gate Email Comparison" if _nodes_named(w, "Gate Email Comparison") else "Claude - Email Comparison"
    con["WA Enabled Check - Comparison"] = {
        "main": [
            [{"node": gate, "type": "main", "index": 0}],
            [{"node": "NoOp - Skip WA Comparison", "type": "main", "index": 0}],
        ]
    }
    con["Claude - Email Comparison"] = {
        "main": [[{"node": "Track Credit - Email", "type": "main", "index": 0}]]
    }
    con["Track Credit - Email"] = {
        "main": [[{"node": "Send WhatsApp - Email Nudge", "type": "main", "index": 0}]]
    }
    con["Send WhatsApp - Email Nudge"] = {
        "main": [[{"node": "Update Lead - Email", "type": "main", "index": 0}]]
    }
    con["NoOp - Skip WA Comparison"] = {"main": [[]]}


def _patch_claude_comparison_whatsapp(w: dict) -> None:
    for n in _nodes_named(w, "Claude - Email Comparison"):
        n.setdefault("parameters", {})["jsonBody"] = CLAUDE_COMPARISON_WA_JSON_BODY
        n["onError"] = "continueRegularOutput"


def _patch_track_credit_comparison(w: dict) -> None:
    for n in _nodes_named(w, "Track Credit - Email"):
        jb = n.get("parameters", {}).get("jsonBody")
        if isinstance(jb, str):
            n["parameters"]["jsonBody"] = jb.replace('"channel": "email"', '"channel": "whatsapp"')


def _patch_prepare_log_comparison(w: dict) -> None:
    for n in _nodes_named(w, "Prepare Log - Email"):
        assigns = (
            n.setdefault("parameters", {})
            .setdefault("assignments", {})
            .setdefault("assignments", [])
        )
        for a in assigns:
            if a.get("name") == "message_summary":
                a["value"] = "3-property comparison sent on WhatsApp"


def _patch_sticky_note(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "🔵 WORKFLOW 2: Follow-Up Engine":
            continue
        n["parameters"]["content"] = (
            "🔵 WORKFLOW 2: Smart Follow-Up Engine\n\n"
            f"{MARKER}\n"
            f"{WA_COMPARISON_MARKER}\n"
            "TRIGGER: Every 1 Hour (24/7)\n"
            "Channels: WhatsApp only\n"
            "Step 1: WhatsApp property recommendations (4hrs)\n"
            "Step 2: WhatsApp urgency (24hrs)\n"
            "Step 3: WhatsApp social proof (3 days)\n"
            "Step 4: WhatsApp 3-property comparison (5 days)\n"
            "Step 5: WhatsApp breakup (8 days)\n"
            "Step 6: Move to cold (14 days)\n"
            "AI generates unique message each time. Salesperson notified at critical stages."
        )
        return


def _ensure_email_wa_nudge_nodes(w: dict) -> None:
    if _nodes_named(w, "Build Email WA Nudge"):
        return

    send_email = _nodes_named(w, "Send Email - Comparison")
    if not send_email:
        raise SystemExit("Send Email - Comparison node not found")
    pos = send_email[0].get("position") or [1200, 5500]
    x, y = pos[0], pos[1]

    build_id = str(uuid.uuid4())
    send_id = str(uuid.uuid4())

    w.setdefault("nodes", []).extend(
        [
            {
                "parameters": {"jsCode": BUILD_EMAIL_WA_NUDGE_JS},
                "id": build_id,
                "name": "Build Email WA Nudge",
                "type": "n8n-nodes-base.code",
                "typeVersion": 2,
                "position": [x + 220, y],
            },
            {
                "parameters": {
                    "method": "POST",
                    "url": FOLLOWUP_WA_URL,
                    "authentication": "none",
                    "sendHeaders": True,
                    "headerParameters": {
                        "parameters": [
                            {"name": "Authorization", "value": FOLLOWUP_WA_AUTH},
                            {"name": "Content-Type", "value": "application/json"},
                        ]
                    },
                    "sendBody": True,
                    "specifyBody": "json",
                    "jsonBody": FOLLOWUP_WA_BODY_FROM_NUDGE,
                    "options": {},
                },
                "id": send_id,
                "name": "Send WhatsApp - Email Nudge",
                "type": "n8n-nodes-base.httpRequest",
                "typeVersion": 4.4,
                "position": [x + 440, y],
                "onError": "continueRegularOutput",
            },
        ]
    )

    con = w.setdefault("connections", {})
    con["Send Email - Comparison"] = {
        "main": [[{"node": "Build Email WA Nudge", "type": "main", "index": 0}]]
    }
    con["Build Email WA Nudge"] = {
        "main": [[{"node": "Send WhatsApp - Email Nudge", "type": "main", "index": 0}]]
    }
    con["Send WhatsApp - Email Nudge"] = {
        "main": [[{"node": "Update Lead - Email", "type": "main", "index": 0}]]
    }


def _patch_prepare_log_email(w: dict) -> None:
    for n in _nodes_named(w, "Prepare Log - Email"):
        assigns = (
            n.setdefault("parameters", {})
            .setdefault("assignments", {})
            .setdefault("assignments", [])
        )
        for a in assigns:
            if a.get("name") == "message_summary":
                a["value"] = "Property comparison email + WhatsApp nudge sent"


def _patch_route_connection_to_wa_urgent(w: dict) -> None:
    con = w.get("connections", {})
    rb = con.get("Route By Action", {}).get("main") or []
    if len(rb) < 2:
        return
    target = SMS_TO_WA_RENAMES["SMS Enabled Check"]
    rb[1] = [{"node": target, "type": "main", "index": 0}]


def repatch_merge_client_into_lead(w: dict) -> dict:
    """Force multi-item merge — must run last in deploy."""
    for n in w.get("nodes", []):
        if n.get("name") != "Merge Client Into Lead":
            continue
        n.setdefault("parameters", {})["jsCode"] = MERGE_CLIENT_INTO_LEAD_JS
        return w
    raise SystemExit("Merge Client Into Lead node not found")


def repatch_followup_claude_prompts(w: dict) -> dict:
    """Re-apply follow-up Claude nodes last in deploy — must win over any later string surgery."""
    _patch_followup_claude_prompts(w)
    _patch_claude_whatsapp_urgent(w)
    return w


def patch_followup_whatsapp_only(w: dict) -> dict:
    """Idempotent: WhatsApp-only follow-up (no SMS, no email)."""
    for old, new in SMS_TO_WA_RENAMES.items():
        _rename_node(w, old, new)

    _patch_smart_action_calculator(w)
    _patch_whatsapp_comparison_timing(w)
    _patch_route_whatsapp_comparison(w)
    _patch_read_leads_supabase(w)
    _patch_supabase_auth_headers(w)
    _patch_persist_last_contact(w)
    _patch_welcome_last_contact(w)
    _patch_merge_client_into_lead(w)
    _patch_skip_noop_no_update(w)
    _patch_followup_send_wa_nodes(w)
    _patch_route_by_action(w)
    _patch_route_connection_to_wa_urgent(w)
    _patch_wa_enabled_check_urgent(w)
    _patch_claude_whatsapp_urgent(w)
    _patch_followup_claude_prompts(w)
    _patch_send_whatsapp_urgent(w)
    _patch_prepare_log_urgent(w)
    _patch_track_credit_urgent(w)
    _patch_log_supabase_urgent(w)
    _patch_notify_salesperson_urgent(w)
    _patch_claude_comparison_whatsapp(w)
    _patch_comparison_branch_wiring(w)
    _patch_track_credit_comparison(w)
    _patch_prepare_log_comparison(w)
    _patch_sticky_note(w)
    return w


def main() -> None:
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    patch_followup_whatsapp_only(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
