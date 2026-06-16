#!/usr/bin/env python3
"""
Patch HTTP Request nodes that notify via WhatsApp Graph API:
- URL + Authorization from $('Fetch Client Config 1') (live token + phone_number_id)
- jsonBody rebuilt with IIFE so `to` uses clients.salesperson_phone (no hardcoded number)
- Avoids n8n `}}` expression terminator bugs (no adjacent }} inside payload)
- onError = continueRegularOutput so salesperson ping never blocks customer replies

Apply after deploy-natural-vaani-reply.py or standalone:

  python3 scripts/patch_notify_graph_http.py /tmp/wf.json > /tmp/wf-patched.json

Then PUT slim payload (same as deploy script).
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

# Dynamic endpoint: Interakt when INTERAKT_API_KEY set, else Graph API
USE_INTERAKT_JS = (
    "(function(){ "
    "var prov = String($env.MESSAGING_PROVIDER || 'auto').toLowerCase(); "
    "var iKey = String($env.INTERAKT_API_KEY || '').trim(); "
    "if (prov === 'meta') return false; "
    "if (prov === 'interakt') return !!iKey; "
    "return !!iKey; "
    "})()"
)

MESSAGES_URL = (
    "={{ (function(){ "
    f"if ({USE_INTERAKT_JS}) return 'https://api.interakt.ai/v1/public/message/'; "
    "var j = $('Fetch Client Config 1').first().json; "
    "var c = Array.isArray(j) ? (j[0] || {}) : (j || {}); "
    "var id = String(c.whatsapp_phone_id || '').trim(); "
    "if (!id) { try { id = String($('Clean Client Config').first().json.whatsapp_phone_id || '').trim(); } catch (e) {} } "
    "return 'https://graph.facebook.com/v18.0/' + id + '/messages'; "
    "})() }}"
)

AUTH_HEADER = (
    "={{ (function(){ "
    f"if ({USE_INTERAKT_JS}) return 'Basic ' + String($env.INTERAKT_API_KEY || '').trim().replace(/[\\r\\n\\t ]+/g, ''); "
    "var j = $('Fetch Client Config 1').first().json; "
    "var c = Array.isArray(j) ? (j[0] || {}) : (j || {}); "
    "var t = String(c.whatsapp_access_token || '').replace(/[\\r\\n\\t ]+/g, ''); "
    "if (!t) { try { t = String($('Clean Client Config').first().json.whatsapp_access_token || '').replace(/[\\r\\n\\t ]+/g, ''); } catch (e) {} } "
    "return 'Bearer ' + t; "
    "})() }}"
)

# Back-compat alias
GRAPH_MESSAGES_URL = MESSAGES_URL
AUTH_BEARER = AUTH_HEADER


def _wrap(body_expr: str) -> str:
    """body_expr = JS expression evaluating to string (message text).

    Must NOT use `text: { body: body }` — adjacent `}}` inside `={{ ... }}` terminates n8n's
    expression parser early (invalid syntax). Build nested objects with separate assignments.
    """
    return (
        "={{ (function(){ "
        "function __salesTo(){ "
        "var j = $('Fetch Client Config 1').first().json; "
        "var c = Array.isArray(j) ? (j[0] || {}) : (j || {}); "
        "var t = String(c.salesperson_phone || '').replace(/\\D/g, ''); "
        "if (t.length === 10 && /^[6-9]/.test(t)) { t = '91' + t; } "
        "return t; "
        "} "
        f"var body = {body_expr}; "
        f"var useInterakt = {USE_INTERAKT_JS}; "
        "var to = __salesTo(); "
        "if (!to) throw new Error('notify_missing_sales_phone'); "
        "if (useInterakt) { "
        "  var cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim(); "
        "  var ccNorm = cc.startsWith('+') ? cc : '+' + cc.replace(/\\D/g, ''); "
        "  var ccDigits = ccNorm.replace(/\\D/g, ''); "
        "  var local = to; "
        "  if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length); "
        "  return JSON.stringify({ countryCode: ccNorm, phoneNumber: local, type: 'Text', "
        "data: { message: String(body || '').substring(0, 4096) } }); "
        "} "
        "var inner = {}; inner.body = body; "
        "var o = {}; o.messaging_product = 'whatsapp'; o.to = to; o.type = 'text'; o.text = inner; "
        "return JSON.stringify(o); "
        "})() }}"
    )
NOTIFY_BODY_INNER: dict[str, str] = {
    "Notify Salesperson - Properties1": (
        "'🏠 ' + $('Route By Intent').item.json.name + "
        "' wants property details. Score: ' + $('Route By Intent').item.json.new_score"
    ),
    "Notify Salesperson - Book Visit": (
        "'🔥 HOT! ' + $('Route By Intent').item.json.name + "
        "' wants to BOOK VISIT! Score: ' + $('Route By Intent').item.json.new_score + ' | CALL NOW!'"
    ),
    "Notify Salesperson - Pricing": (
        "'💰 ' + $('Route By Intent').item.json.name + "
        "' asked about pricing. Score: ' + $('Route By Intent').item.json.new_score"
    ),
    "Notify Salesperson - Connect Owner": (
        "'📞 ' + $('Route By Intent').item.json.name + "
        "' wants to speak with you! Phone: ' + $('Route By Intent').item.json.phone + ' | CALL IN 15 MINS!'"
    ),
    "Notify Salesperson - Nurture": (
        "'💬 ' + $('Route By Intent').item.json.name + ' replied. Intent: ' + "
        "$('Route By Intent').item.json.intent + ' | Score: ' + $('Route By Intent').item.json.new_score"
    ),
    "Notify Salesperson - Remove": (
        "'👋 ' + $('Route By Intent').item.json.name + ' said NOT INTERESTED. Removed from follow-up.'"
    ),
    "Notify Salesperson - Properties": (
        "'🔔 ' + $('Route By Action').item.json.name + ' | ' + $('Route By Action').item.json.old_status + "
        "' → ' + $('Route By Action').item.json.new_status + ' | Score: ' + "
        "$('Route By Action').item.json.new_score + ' | Property recs sent.'"
    ),
    "Notify Salesperson - SMS": (
        "'🔔 ' + $('Route By Action').item.json.name + ' | Score: ' + "
        "$('Route By Action').item.json.new_score + ' | Urgent SMS sent.'"
    ),
    "Notify Salesperson - Social Proof": (
        "'📋 ' + $('Route By Action').item.json.name + "
        "' got social proof msg (step 4/6). Score: ' + $('Route By Action').item.json.new_score"
    ),
    "Notify Salesperson - Email": (
        "'📧 Comparison email sent to ' + $('Route By Action').item.json.name + "
        "' | Score: ' + $('Route By Action').item.json.new_score"
    ),
    "Notify Salesperson - Breakup": (
        "'⚠️ FINAL follow-up sent to ' + $('Route By Action').item.json.name + "
        "' | Score: ' + $('Route By Action').item.json.new_score + "
        "' | Consider personal call within 48hrs.'"
    ),
    "Notify Salesperson - Unknown Number": (
        "'❓ Unknown number: ' + $('Extract Phone Number').item.json.clean_phone + "
        "' | Msg: ' + $('Extract Phone Number').item.json.message_body"
    ),
    "Notify Salesperson - 24hr Reminder": (
        "'📅 24hr reminder sent to ' + $('Route By Visit Action').item.json.name + "
        "\" for tomorrow's site visit.\""
    ),
    "Notify Salesperson - 2hr Reminder": (
        "'⏰ 2hr reminder sent to ' + $('Route By Visit Action').item.json.name + "
        "\" for today's site visit.\""
    ),
    "Notify Salesperson - No Show": (
        "'😕 NO SHOW: ' + $('Route By Visit Action').item.json.name + "
        "\" didn't come for site visit.\""
    ),
    "Notify Salesperson - Post Visit": (
        "'✅ Post-visit msg sent to ' + $('Route By Visit Action').item.json.name + '. Ask for feedback.'"
    ),
    "Confirm Takeover": (
        "'✅ TAKEOVER CONFIRMED\\nName: ' + $json[0].name + '\\nLead: ' + $json[0].lead_id + "
        "'\\nAI paused. Reply AI ' + $json[0].lead_id + ' to hand back.'"
    ),
    "Confirm Handback": (
        "'🤖 AI MODE RESTORED\\nName: ' + $json[0].name + '\\nVaani will handle this lead again.'"
    ),
    "Notify Salesperson - Cold Lead": (
        "'❄️ COLD LEAD — 15 Days Cycle Complete\\n\\nClient: Sarthak Singapore Group\\nLead: ' + "
        "$('Route By Action').item.json.name + '\\nPhone: ' + $('Route By Action').item.json.phone + "
        "'\\nScore: ' + $('Route By Action').item.json.new_score + '\\nBudget: ' + "
        "($('Route By Action').item.json.budget || 'N/A') + '\\nSource: ' + "
        "($('Route By Action').item.json.source || 'N/A') + "
        "'\\n\\n🔒 Vaani has been locked out. You must now:\\n• Send campaigns manually via old number\\n"
        "• Reply manually if they message\\n• Vaani will NOT respond to this lead'"
    ),
}

WELCOME_NOTIFY_JSON_BODY = (
    "={{ (function(){ "
    f"var useInterakt = {USE_INTERAKT_JS}; "
    "var toRaw = String($('Get Assigned Salesperson').first().json.salesperson_phone || '').replace(/\\D/g, ''); "
    "var to = toRaw; "
    "if (to.length === 10) to = '91' + to; "
    "var body = String($json.alert_message || ('🔔 New lead — ' + "
    "($('Normalize Lead Data').first().json.name || 'Lead') + ' | Phone: ' + "
    "($('Normalize Lead Data').first().json.phone || '') + ' | ID: ' + "
    "($('Normalize Lead Data').first().json.lead_id || '') + ' | Source: ' + "
    "($('Normalize Lead Data').first().json.source || ''))).substring(0, 4096); "
    "if (useInterakt) { "
    "  var cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim(); "
    "  var ccNorm = cc.startsWith('+') ? cc : '+' + cc.replace(/\\D/g, ''); "
    "  var ccDigits = ccNorm.replace(/\\D/g, ''); "
    "  var local = to; "
    "  if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length); "
    "  return { countryCode: ccNorm, phoneNumber: local, type: 'Text', data: { message: body } }; "
    "} "
    "var inner = {}; inner.body = body; "
    "var o = {}; o.messaging_product = 'whatsapp'; o.to = to; o.type = 'text'; o.text = inner; "
    "return o; "
    "})() }}"
)

# jsonBody already mostly dynamic — only normalize URL/auth + brace relax if needed
KEEP_JSONBODY_NAMES = frozenset(
    {
        "Notify Salesperson - Visit Booked",
        "Notify Salesperson - Human Timeout",
        "Notify Salesperson - Duplicate",
    }
)


def _notify_needs_repair(jb: str | None) -> bool:
    if not jb or not isinstance(jb, str):
        return False
    if "Route By '" in jb or re.search(r"\$\(['\"]Route By\s*['\"]\s*\+", jb):
        return True
    # `text: { body: ... }` inside expression source — adjacent `}}` breaks n8n parser
    if re.search(r"text\s*:\s*\{\s*body\s*:", jb):
        return True
    return False


def _ensure_graph_auth_headers(p: dict) -> None:
    """Interakt Basic or Graph Bearer from client config."""
    hdrs = p.setdefault("headerParameters", {})
    plist = hdrs.setdefault("parameters", [])
    if not isinstance(plist, list):
        return
    auth: dict | None = None
    ctype: dict | None = None
    for h in plist:
        if not isinstance(h, dict):
            continue
        if h.get("name") == "Authorization":
            auth = h
        elif h.get("name") == "Content-Type":
            ctype = h
    if auth is None:
        plist.insert(0, {"name": "Authorization", "value": AUTH_HEADER})
    else:
        auth["value"] = AUTH_HEADER
    if ctype is None:
        plist.append({"name": "Content-Type", "value": "application/json"})
    else:
        ctype["value"] = "application/json"
    p["authentication"] = "none"


def patch_notify_http_nodes(w: dict) -> dict:
    for n in w.get("nodes", []):
        raw_name = n.get("name") or ""
        clean_name = raw_name.strip()
        p = n.get("parameters") or {}
        url = p.get("url") or ""
        if "graph.facebook.com" not in str(url):
            continue
        # Billing / env-specific helpers — leave URL expression if not static id
        if clean_name.startswith("Notify Harshit") or clean_name.startswith("Notify Client"):
            n["onError"] = "continueRegularOutput"
            continue

        p["url"] = MESSAGES_URL
        _ensure_graph_auth_headers(p)

        n["onError"] = "continueRegularOutput"

        jb = p.get("jsonBody")
        if clean_name == "Notify Salesperson via WhatsApp":
            p["jsonBody"] = WELCOME_NOTIFY_JSON_BODY
        elif clean_name in NOTIFY_BODY_INNER:
            if _notify_needs_repair(jb) or jb != _wrap(NOTIFY_BODY_INNER[clean_name]):
                p["jsonBody"] = _wrap(NOTIFY_BODY_INNER[clean_name])
        elif clean_name in KEEP_JSONBODY_NAMES:
            if isinstance(jb, str):
                p["jsonBody"] = relax_braces(jb)
        else:
            if isinstance(jb, str) and _notify_needs_repair(jb):
                p["jsonBody"] = relax_braces(jb)
            elif isinstance(jb, str) and '"916265447844"' in jb and clean_name not in KEEP_JSONBODY_NAMES:
                p["jsonBody"] = relax_braces(jb)

    return w


def relax_braces(s: str) -> str:
    if "JSON.stringify" not in s:
        return s
    out = s
    for _ in range(24):
        nxt = out.replace("}})", "} } )")
        if nxt == out:
            break
        out = nxt
    return out


def strip_for_put(w: dict) -> dict:
    return {
        "name": w["name"],
        "nodes": w["nodes"],
        "connections": w.get("connections"),
        "staticData": w.get("staticData"),
        "settings": {"executionOrder": (w.get("settings") or {}).get("executionOrder", "v1")},
    }


def main() -> None:
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(src.read_text(encoding="utf-8"))
    w = patch_notify_http_nodes(w)
    sys.stdout.write(json.dumps(strip_for_put(w)))


if __name__ == "__main__":
    main()
