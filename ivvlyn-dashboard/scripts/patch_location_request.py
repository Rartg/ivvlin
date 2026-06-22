#!/usr/bin/env python3
"""Location/map requests: enforce Google Maps link in replies + notify project salesperson on WhatsApp."""

from __future__ import annotations

import json
import re
import sys
import uuid
from copy import deepcopy
from pathlib import Path

MARKER = "[ivvlyn] location request v1"
IF_NODE = "Location Requested?"
NOTIFY_NODE = "Notify Salesperson - Location Request"
PASS_NODE = "Pass Location Notify"

LOCATION_DETECT_JS = r"""
function wantsSalespersonContact(msg) {
  const s = String(msg || '').trim();
  if (!s) return false;
  const low = s.toLowerCase();
  if (/\b(location|google\s*maps?|maps?\s*link|kahan|kidhar|address)\b/i.test(s)) return false;
  if (
    /\b(salesperson|sales\s*person|specialist|agent|executive|representative)\b/i.test(s) &&
    /\b(phone|number|no\.|contact|call|mobile|whatsapp)\b/i.test(s)
  ) return true;
  if (/\b(phone\s*no|contact\s*number|number\s*bhej|no\s*bhej|ka\s*number|ki\s*no)\b/i.test(low)) {
    return /\b(sales|specialist|person|sp|agent|executive|salesperson)\b/i.test(low);
  }
  return /\bsend\s+me\b/i.test(low) && /\b(phone|number|no\.)\b/i.test(low) && /\b(sales|specialist|person|sp|salesperson)\b/i.test(low);
}
function wantsLocation(msg) {
  const s = String(msg || '').trim();
  if (!s) return false;
  if (/button_reply/i.test(s) && /location/i.test(s)) return true;
  try {
    const j = JSON.parse(s);
    const title = String(j?.button_reply?.title || j?.title || '').toLowerCase();
    if (title.includes('location') || title.includes('map')) return true;
  } catch (e) {}
  return /\b(location|google\s*maps?|maps?\s*link|gmaps|directions?|kahan\s*hai|kaha\s*hai|kidhar|address\s*(bhej|send|share|do|de)|location\s*(bhej|send|share|do|de|on)|send\s*(the\s*)?location|share\s*(the\s*)?location|exact\s*location|site\s*location|map\s*pe|maps\s*pe)\b/i.test(s);
}
"""

PARSE_SIGNAL_APPEND = f"""
// {MARKER}
{LOCATION_DETECT_JS}
const __msgBody = $('Extract Phone Number').first().json.message_body || '';
let __signals = parsed.signals || {{}};
if (!__signals.location_asked && wantsLocation(__msgBody) && !wantsSalespersonContact(__msgBody)) {{
  __signals = {{ ...__signals, location_asked: true }};
}}
let __shouldNotify = parsed.should_notify_owner || false;
let __suggested = parsed.suggested_action || 'nurture';
if (__signals.location_asked && !wantsSalespersonContact(__msgBody)) {{
  __shouldNotify = true;
  if (!__suggested || __suggested === 'nurture' || __suggested === 'none') __suggested = 'send_location';
}}
if (wantsSalespersonContact(__msgBody)) {{
  __signals = {{ ...__signals, location_asked: false }};
  if (__suggested === 'send_location') __suggested = 'nurture';
}}
"""

PARSE_SIGNAL_REPLACE_SIGNALS = "signals: parsed.signals || {},"
PARSE_SIGNAL_NEW = (
    "signals: __signals,\n"
    "    suggested_action: __suggested,\n"
    "    should_notify_owner: __shouldNotify,"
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

NOTIFY_JSON_BODY = (
    "={{ (function(){ "
    "var useInterakt = false; "  # internal team alerts — Interakt rejects non-customer numbers
    "function fmtPhone(d) { "
    "  var t = String(d || '').replace(/\\D/g, ''); "
    "  if (t.length === 10) t = '91' + t; "
    "  return t; "
    "} "
    "function displayPhone(d) { "
    "  var t = fmtPhone(d); "
    "  if (t.length === 12 && t.startsWith('91')) return '+91 ' + t.slice(2, 7) + ' ' + t.slice(7); "
    "  return t ? '+' + t : ''; "
    "} "
    "var lead = $('Enrich Reply Salesperson').first().json || $('Rule-Based Scoring Engine').first().json || {}; "
    "var to = fmtPhone(lead.primary_salesperson_phone || lead.salesperson_phone || ''); "
    "if (!to) { "
    "  var j = $('Fetch Client Config 1').first().json; "
    "  var c = Array.isArray(j) ? (j[0] || {}) : (j || {}); "
    "  to = fmtPhone(c.salesperson_phone || ''); "
    "} "
    "if (!to) throw new Error('notify_missing_sales_phone'); "
    "var spName = String(lead.primary_salesperson_name || lead.assigned_to || '').trim(); "
    "var spDisp = displayPhone(lead.primary_salesperson_phone || lead.salesperson_phone || to); "
    "var proj = String(lead.primary_project_name || lead.property_interest || 'project').trim(); "
    "var loc = String(lead.primary_location_text || '').trim(); "
    "var map = String(lead.primary_map_link || '').trim(); "
    "var msgSnippet = String(lead.message_body || '').substring(0, 200); "
    "var addr = loc || '—'; "
    "var mapLine = map || '—'; "
    "var spLine = spName ? ('Your contact shown to lead: ' + spName + ' — ' + spDisp) : '—'; "
    "var tplName = String($env.SSP_WA_TPL_SALES_LOCATION || 'ssp_sales_location_request').trim(); "
    "var tplLang = String($env.INTERAKT_TEMPLATE_LANG || $env.SSP_WA_TEMPLATE_LANG || 'en').trim(); "
    "function tplSanitize(v){return String(v==null?'':v).replace(/[\\t\\r\\n]+/g,' ').replace(/ {3,}/g,'  ').trim().substring(0,1024);} "
    "var bodyVals = [String(lead.name || 'Unknown'), String(lead.phone || ''), proj, msgSnippet, addr, mapLine, spLine].map(tplSanitize); "
    "if (useInterakt) { "
    "  var cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim(); "
    "  var ccNorm = cc.startsWith('+') ? cc : '+' + cc.replace(/\\D/g, ''); "
    "  var ccDigits = ccNorm.replace(/\\D/g, ''); "
    "  var local = to; "
    "  if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length); "
    "  if (!tplName) throw new Error('wa_sales_location_template_missing'); "
    "  return { countryCode: ccNorm, phoneNumber: local, type: 'Template', "
    "    template: { name: tplName, languageCode: tplLang, bodyValues: bodyVals } }; "
    "} "
    "if (tplName) { "
    "  var params = bodyVals.map(function(p){ return { type: 'text', text: String(p || '').substring(0, 1024) }; }); "
    "  var langObj = {}; langObj.code = tplLang; "
    "  var tpl = {}; tpl.name = tplName; tpl.language = langObj; "
    "  tpl.components = [{ type: 'body', parameters: params }]; "
    "  var o = {}; o.messaging_product = 'whatsapp'; o.to = to; o.type = 'template'; o.template = tpl; "
    "  return o; "
    "} "
    "var body = '📍 LOCATION REQUEST\\n\\n'"
    "  + 'Lead: ' + String(lead.name || 'Unknown') + '\\n'"
    "  + 'Phone: ' + String(lead.phone || '') + '\\n'"
    "  + 'Project: ' + proj + '\\n'"
    "  + 'Message: ' + msgSnippet + '\\n\\n'"
    "  + 'Address: ' + addr + '\\n'"
    "  + 'Map: ' + mapLine + '\\n\\n'"
    "  + 'Vaani shared map + address with the lead.' + (spName ? '\\n' + spLine : ''); "
    "var inner = {}; inner.body = String(body).substring(0, 4096); "
    "var o2 = {}; o2.messaging_product = 'whatsapp'; o2.to = to; o2.type = 'text'; o2.text = inner; "
    "return o2; "
    "})() }}"
)

MESSAGES_URL = (
    "={{ (function(){ "
    f"if ({USE_INTERAKT_JS}) return 'https://api.interakt.ai/v1/public/message/'; "
    "var j = $('Fetch Client Config 1').first().json; "
    "var c = Array.isArray(j) ? (j[0] || {}) : (j || {}); "
    "var id = String(c.whatsapp_phone_id || '').trim(); "
    "return 'https://graph.facebook.com/v18.0/' + id + '/messages'; "
    "})() }}"
)

AUTH_HEADER = (
    "={{ (function(){ "
    f"if ({USE_INTERAKT_JS}) return 'Basic ' + String($env.INTERAKT_API_KEY || '').trim().replace(/[\\r\\n\\t ]+/g, ''); "
    "var j = $('Fetch Client Config 1').first().json; "
    "var c = Array.isArray(j) ? (j[0] || {}) : (j || {}); "
    "var t = String(c.whatsapp_access_token || '').replace(/[\\r\\n\\t ]+/g, ''); "
    "return 'Bearer ' + t; "
    "})() }}"
)

PASS_JS = f"""// {MARKER}
const lead = $('Enrich Reply Salesperson').first().json || {{}};
return [{{ json: lead }}];
"""

SIGNAL_RULES = (
    "\\nRules for location: If the lead asks for location, Google Maps link, directions, "
    "where the project is, address on map, or taps a Location button — set signals.location_asked true, "
    "should_notify_owner true, suggested_action send_location, intent location_request."
)


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def patch_claude_extract_signals(w: dict) -> None:
    n = _node_by_name(w, "Claude - Extract Signals")
    if not n:
        return
    params = (n.get("parameters") or {}).get("bodyParameters", {}).get("parameters", [])
    for par in params:
        if par.get("name") != "messages":
            continue
        v = str(par.get("value") or "")
        if MARKER in v:
            return
        if "location_asked" not in v:
            continue
        if "send_location" not in v:
            v = v.replace(
                '"suggested_action": "book_visit|send_brochure|send_pricing|nurture|pause_followup|remove|none"',
                '"suggested_action": "book_visit|send_brochure|send_pricing|send_location|nurture|pause_followup|remove|none"',
                1,
            )
            v = v.replace(
                '"intent": "site_visit_request|price_query|brochure_request|callback_request|configuration_query|budget_shared|interested|low_intent|not_interested|remove_request|other"',
                '"intent": "site_visit_request|price_query|brochure_request|location_request|callback_request|configuration_query|budget_shared|interested|low_intent|not_interested|remove_request|other"',
                1,
            )
        if SIGNAL_RULES.strip() not in v:
            v = v.replace(
                "Extract signals and return JSON only.",
                SIGNAL_RULES + "\\n\\nExtract signals and return JSON only. // " + MARKER,
                1,
            )
        par["value"] = v
        return


def patch_parse_signal_response(w: dict) -> None:
    n = _node_by_name(w, "Parse Signal Response")
    if not n:
        return
    js = (n.get("parameters") or {}).get("jsCode", "")
    if MARKER in js:
        return
    if PARSE_SIGNAL_REPLACE_SIGNALS not in js:
        return
    js = js.replace(
        "  const msgBody = $('Extract Phone Number').first().json.message_body || '';\n  const inferredInterest = inferInterest(msgBody);",
        PARSE_SIGNAL_APPEND
        + "\n  const msgBody = __msgBody;\n  const inferredInterest = inferInterest(msgBody);",
        1,
    )
    js = js.replace(
        PARSE_SIGNAL_REPLACE_SIGNALS
        + "\n    intent: parsed.intent || 'other',\n"
        + "    sentiment: parsed.sentiment || 'neutral',\n"
        + "    detected_language: parsed.detected_language || 'en',\n"
        + "    suggested_action: parsed.suggested_action || 'nurture',",
        "    intent: parsed.intent || (__signals.location_asked ? 'location_request' : 'other'),\n"
        + "    sentiment: parsed.sentiment || 'neutral',\n"
        + "    detected_language: parsed.detected_language || 'en',\n"
        + PARSE_SIGNAL_NEW,
        1,
    )
    js = js.replace(
        "    should_notify_owner: parsed.should_notify_owner || false,",
        "",
        1,
    )
    n["parameters"]["jsCode"] = js


def patch_rule_based_scoring_notify(w: dict) -> None:
    n = _node_by_name(w, "Rule-Based Scoring Engine")
    if not n:
        return
    js = (n.get("parameters") or {}).get("jsCode", "")
    if "location_asked_notify" in js:
        return
    old = (
        "  const shouldNotify = signals.site_visit_requested || signals.callback_requested || "
        "signals.price_asked || signals.not_interested || blocked || score >= 70;"
    )
    new = (
        "  const shouldNotify = signals.site_visit_requested || signals.callback_requested || "
        "signals.price_asked || signals.location_asked || signals.not_interested || blocked || score >= 70; "
        "// location_asked_notify"
    )
    if old in js:
        js = js.replace(old, new, 1)
    if "signals.location_asked) parts.push" not in js:
        js = js.replace(
            "  if (signals.price_asked) parts.push('asked price');",
            "  if (signals.price_asked) parts.push('asked price');\n"
            "  if (signals.location_asked) parts.push('asked for location/map');",
            1,
        )
    n["parameters"]["jsCode"] = js


def _ensure_pass_node(w: dict, position: list[int]) -> None:
    n = _node_by_name(w, PASS_NODE)
    if n:
        n.setdefault("parameters", {})["jsCode"] = PASS_JS
        return
    w.setdefault("nodes", []).append(
        {
            "parameters": {"jsCode": PASS_JS},
            "id": str(uuid.uuid4()),
            "name": PASS_NODE,
            "type": "n8n-nodes-base.code",
            "typeVersion": 2,
            "position": position,
        }
    )


def _ensure_if_node(w: dict, position: list[int]) -> None:
    n = _node_by_name(w, IF_NODE)
    if n:
        return
    w.setdefault("nodes", []).append(
        {
            "parameters": {
                "conditions": {
                    "options": {"caseSensitive": False, "typeValidation": "loose", "version": 2},
                    "conditions": [
                        {
                            "id": str(uuid.uuid4()),
                            "leftValue": "={{ !!($json.signals?.location_asked) }}",
                            "rightValue": True,
                            "operator": {"type": "boolean", "operation": "true"},
                        }
                    ],
                    "combinator": "and",
                },
                "options": {},
            },
            "id": str(uuid.uuid4()),
            "name": IF_NODE,
            "type": "n8n-nodes-base.if",
            "typeVersion": 2.2,
            "position": position,
        }
    )


def _ensure_notify_node(w: dict, position: list[int]) -> None:
    n = _node_by_name(w, NOTIFY_NODE)
    if n:
        n["parameters"] = {
            "method": "POST",
            "url": MESSAGES_URL,
            "sendHeaders": True,
            "headerParameters": {
                "parameters": [
                    {"name": "Authorization", "value": AUTH_HEADER},
                    {"name": "Content-Type", "value": "application/json"},
                ]
            },
            "sendBody": True,
            "specifyBody": "json",
            "jsonBody": NOTIFY_JSON_BODY,
            "options": {},
            "authentication": "none",
        }
        n["onError"] = "continueRegularOutput"
        return
    w.setdefault("nodes", []).append(
        {
            "parameters": {
                "method": "POST",
                "url": MESSAGES_URL,
                "sendHeaders": True,
                "headerParameters": {
                    "parameters": [
                        {"name": "Authorization", "value": AUTH_HEADER},
                        {"name": "Content-Type", "value": "application/json"},
                    ]
                },
                "sendBody": True,
                "specifyBody": "json",
                "jsonBody": NOTIFY_JSON_BODY,
                "options": {},
                "authentication": "none",
            },
            "id": str(uuid.uuid4()),
            "name": NOTIFY_NODE,
            "type": "n8n-nodes-base.httpRequest",
            "typeVersion": 4.4,
            "position": position,
            "onError": "continueRegularOutput",
        }
    )


def patch_location_notify_wiring(w: dict) -> None:
    enrich = _node_by_name(w, "Enrich Reply Salesperson")
    fmt = _node_by_name(w, "Format Thread for Claude")
    if not enrich or not fmt:
        return
    ex, ey = enrich.get("position") or [0, 0]
    _ensure_if_node(w, [ex + 220, ey])
    _ensure_notify_node(w, [ex + 440, ey - 80])
    _ensure_pass_node(w, [ex + 440, ey + 80])

    con = w.setdefault("connections", {})
    con["Enrich Reply Salesperson"] = {
        "main": [[{"node": IF_NODE, "type": "main", "index": 0}]]
    }
    con[IF_NODE] = {
        "main": [
            [{"node": NOTIFY_NODE, "type": "main", "index": 0}],
            [{"node": PASS_NODE, "type": "main", "index": 0}],
        ]
    }
    con[NOTIFY_NODE] = {
        "main": [[{"node": PASS_NODE, "type": "main", "index": 0}]]
    }
    con[PASS_NODE] = {
        "main": [[{"node": "Format Thread for Claude", "type": "main", "index": 0}]]
    }


def patch_location_request(w: dict) -> dict:
    w = deepcopy(w)
    patch_claude_extract_signals(w)
    patch_parse_signal_response(w)
    patch_rule_based_scoring_notify(w)
    patch_location_notify_wiring(w)
    return w


def main() -> None:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    w = patch_location_request(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
