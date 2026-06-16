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
VAANI_VOICE_HELPERS_JS = _vmod.VAANI_VOICE_HELPERS_JS
VOICE_MARKER = "[ivvlyn] vaani voice rules"

MARKER = "[ivvlyn] followup whatsapp only"
TIMING_MARKER = "[ivvlyn] followup timing fix"
SKIP_NO_UPDATE_MARKER = "[ivvlyn] skip noop no update"
MERGE_CLIENT_MARKER = "[ivvlyn] merge client config fix"
SUPABASE_KEY_EXPR = "={{ $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY }}"
SUPABASE_AUTH_BEARER = "=Bearer {{ $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY }}"
READ_LEADS_URL = (
    "={{ $env.SUPABASE_URL }}/rest/v1/leads?select=*"
    "&follow_up_step=gte.1&follow_up_step=lte.6"
    "&cold_locked=eq.false&follow_up_paused=eq.false&dnd=eq.false"
    "&status=not.in.(closed,lost)&mode=neq.human"
)

SKIP_WA_NOOP_NODES = (
    "NoOp - Skip WA Properties",
    "NoOp - Skip WA Urgent",
    "NoOp - Skip WA Social Proof",
    "NoOp - Skip WA Breakup",
)

FOLLOWUP_SEND_WA_NODES = (
    "Send WhatsApp - Properties",
    "Send WhatsApp - Social Proof",
    "Send WhatsApp - Breakup",
)

MERGE_CLIENT_INTO_LEAD_JS = (
    f"// {MERGE_CLIENT_MARKER}\n"
    "const lead = $input.first().json;\n"
    "const calc = $('Smart Action Calculator').item.json;\n"
    "const raw = $('Fetch Client Config 2').first().json || {};\n"
    "const client = Array.isArray(raw) ? (raw[0] || {}) : raw;\n"
    "const interaktKey = String($env.INTERAKT_API_KEY || '').trim();\n"
    "return [{ json: {\n"
    "  ...calc,\n"
    "  client,\n"
    "  wa_enabled: !!(client.whatsapp_enabled || interaktKey),\n"
    "  sms_enabled: client.sms_enabled || false,\n"
    "  ig_enabled: client.instagram_enabled || false,\n"
    "  fb_enabled: client.facebook_enabled || false,\n"
    "  msg91_key: client.msg91_auth_key || '',\n"
    "  wa_phone_id: client.whatsapp_phone_id || "
    "String($env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim(),\n"
    "  wa_token: client.whatsapp_access_token || "
    "String($env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim(),\n"
    "  salesperson: calc.primary_salesperson_phone || '',\n"
    "  primary_salesperson_name: calc.primary_salesperson_name || '',\n"
    "  primary_salesperson_phone: calc.primary_salesperson_phone || '',\n"
    "  system_prompt: client.system_prompt || ''\n"
    "} }];"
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
    rules_js = json.dumps(VAANI_FOLLOWUP_PROMPT_RULES)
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
    "Write an urgent WhatsApp follow-up (80-100 words). Create urgency (limited units/price increase/high demand). "
    "Include a clear call-to-action for site visit or reply. Use 2-4 emojis naturally. "
    "Sound human, not bot. Return ONLY the message."
)

CLAUDE_PROPERTIES_PROMPT = _claude_followup_messages_expr(
    "Write a WhatsApp property follow-up 130-150 words. Mention 2 specific properties with details. "
    "Create urgency. End with weekend site visit offer. Use 4-6 emojis naturally. "
    "Sound like a real person, not a bot. Return ONLY the message."
)

CLAUDE_SOCIAL_PROOF_PROMPT = _claude_followup_messages_expr(
    "Write a WhatsApp social proof message 120-140 words. Share a specific success story with client "
    "testimonial. Make it relatable and inspiring. Soft call-to-action for private showing. "
    "Use 3-5 emojis naturally. Sound like sharing a friend's success story. Return ONLY the message."
)

CLAUDE_BREAKUP_PROMPT = _claude_followup_messages_expr(
    "Write a warm goodbye message under 80 words. Tone: Understanding friend, zero pressure. "
    "We understand they might be busy, no hard feelings, we're here whenever ready. "
    "Include 2-3 emojis. Sound human and caring, NOT salesy. Return ONLY the message."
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


def _patch_smart_action_calculator(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Smart Action Calculator":
            continue
        c = n.setdefault("parameters", {}).get("jsCode")
        if not isinstance(c, str):
            raise SystemExit("Smart Action Calculator: missing jsCode")
        if TIMING_MARKER in c and "whatsapp_urgent" in c:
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
            "  const paused = item.json.follow_up_paused === true || "
            "String(item.json.follow_up_paused).toLowerCase() === 'true';\n"
            "  const coldLocked = item.json.cold_locked === true || "
            "String(item.json.cold_locked).toLowerCase() === 'true';\n"
            "  const dnd = item.json.dnd === true || "
            "String(item.json.dnd).toLowerCase() === 'true';\n"
            "  const humanMode = String(item.json.mode || '').toLowerCase() === 'human';\n"
            "  if (paused || coldLocked || dnd || humanMode || step === 0 || step >= 7) {\n"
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
            n["onError"] = "continueRegularOutput"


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
        n["onError"] = "continueRegularOutput"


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


def _patch_sticky_note(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "🔵 WORKFLOW 2: Follow-Up Engine":
            continue
        c = n.get("parameters", {}).get("content") or ""
        if MARKER in c:
            return
        n["parameters"]["content"] = (
            "🔵 WORKFLOW 2: Smart Follow-Up Engine\n\n"
            f"{MARKER}\n"
            "TRIGGER: Every 1 Hour (24/7)\n"
            "Channels: WhatsApp + Email only (no SMS)\n"
            "Step 1: WhatsApp property recommendations (4hrs)\n"
            "Step 2: WhatsApp urgency (24hrs)\n"
            "Step 3: WhatsApp social proof (3 days)\n"
            "Step 4: Email comparison + WhatsApp nudge (5 days)\n"
            "Step 5: WhatsApp breakup (8 days)\n"
            "Step 6: Move to cold (14 days)\n"
            "AI generates unique message each time. Salesperson notified at critical stages."
        )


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


def repatch_followup_claude_prompts(w: dict) -> dict:
    """Re-apply follow-up Claude nodes last in deploy — must win over any later string surgery."""
    _patch_followup_claude_prompts(w)
    _patch_claude_whatsapp_urgent(w)
    return w


def patch_followup_whatsapp_only(w: dict) -> dict:
    """Idempotent: WhatsApp-only follow-up + email paired with WA nudge."""
    for old, new in SMS_TO_WA_RENAMES.items():
        _rename_node(w, old, new)

    _patch_smart_action_calculator(w)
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
    _ensure_email_wa_nudge_nodes(w)
    _patch_prepare_log_email(w)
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
