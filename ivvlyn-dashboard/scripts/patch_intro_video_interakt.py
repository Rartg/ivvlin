#!/usr/bin/env python3
"""Send Intro Video Link via Interakt when INTERAKT_API_KEY is set (else Meta Graph)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

MARKER = "[ivvlyn] intro video interakt v8 ctwa-no-wrong-video-fallback"
DEFAULT_INTRO_LINK = "https://youtu.be/NKRHTXwnvC0?si=nT6FuVwByhSSiOvT"
INTRO_SESSION_BODY_PREFIX = (
    "Namaste! 🙏\\n\\nWelcome to Sarthak Singapore Group — where trust meets excellence.\\n\\n"
)
INTRO_SESSION_BODY_SUFFIX = "\\n\\n🎥"

USE_INTERAKT_JS = (
    "(function(){ "
    "var prov = String($env.MESSAGING_PROVIDER || 'auto').toLowerCase(); "
    "var iKey = String($env.INTERAKT_API_KEY || '').trim(); "
    "if (prov === 'meta') return false; "
    "if (prov === 'interakt') return !!iKey; "
    "return !!iKey; "
    "})()"
)

INTRO_URL_EXPR = (
    "={{ (function(){ "
    f"if ({USE_INTERAKT_JS}) return 'https://api.interakt.ai/v1/public/message/'; "
    "var id = ''; "
    "try { id = String($('Clean Client Config').first().json.whatsapp_phone_id || '').trim(); } catch (e) {} "
    "if (!id) id = String($env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim(); "
    "return 'https://graph.facebook.com/v18.0/' + id + '/messages'; "
    "})() }}"
)

INTRO_AUTH_EXPR = (
    "={{ (function(){ "
    f"if ({USE_INTERAKT_JS}) return 'Basic ' + String($env.INTERAKT_API_KEY || '').trim().replace(/[\\r\\n\\t ]+/g, ''); "
    "var t = ''; "
    "try { t = String($('Clean Client Config').first().json.whatsapp_access_token || '').trim(); } catch (e) {} "
    "if (!t) t = String($env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim(); "
    "return 'Bearer ' + t.replace(/[\\r\\n\\t \\u00a0]+/g, ''); "
    "})() }}"
)

INTRO_BODY_EXPR = (
    "={{ (function(){ "
    f"var useInterakt = {USE_INTERAKT_JS}; "
    "var prep = $('Prepare WA Request').first().json || {}; "
    "var nl = $('Normalize Lead Data').first().json || {}; "
    "var src = String(nl.primary_source || nl.source || prep.source || '').toLowerCase(); "
    "var isLeadForm = src.indexOf('lead_form') >= 0 || src.indexOf('meta_lead') >= 0; "
    "var isInbound = src.indexOf('inbound') >= 0 || src.indexOf('ctwa') >= 0; "
    "var rawTo = String(prep.wa_to || prep.phone || prep.phone_number || nl.phone || '').trim(); "
    "var to = rawTo.replace(/\\D/g, ''); "
    "if (to.length === 10) to = '91' + to; "
    "if (!to) throw new Error('wa_send_missing_to_video_link'); "
    "var link = String(prep.primary_video_url || '').trim(); "
    "if (!link) { "
    "  try { "
    "    var bm = $('Budget Matcher').first().json || {}; "
    "    link = String(bm.primary_video_url || (bm.primary_project && bm.primary_project.video_url) || '').trim(); "
    "  } catch (e) {} "
    "} "
    "var isCtwa = src.indexOf('ctwa') >= 0 || String(nl.ctwa_matched || prep.ctwa_matched || '').toLowerCase() === 'true'; "
    f"if (!link && !isCtwa) link = '{DEFAULT_INTRO_LINK}'; "
    f"var body = '{INTRO_SESSION_BODY_PREFIX}' + link + '{INTRO_SESSION_BODY_SUFFIX}'; "
    "if (!link && isCtwa) { "
    "  body = 'Namaste! 🙏\\n\\nWelcome to Sarthak Singapore Group — where trust meets excellence.'; "
    "} "
    "var forceTpl = isLeadForm && !isInbound; "
    "var tplName = String($env.SSP_WA_TPL_LEAD_INTRO || 'ssp_lead_intro_1').trim(); "
    "function tplSanitize(v){return String(v==null?'':v).replace(/[\\t\\r\\n]+/g,' ').replace(/ {3,}/g,'  ').trim().substring(0,1024);} "
    "var tplLang = String($env.INTERAKT_TEMPLATE_LANG || $env.SSP_WA_TEMPLATE_LANG || 'en').trim(); "
    "if (forceTpl && tplName) { "
    "  if (useInterakt) { "
    "    var cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim(); "
    "    if (!cc.startsWith('+')) cc = '+' + cc.replace(/\\D/g, ''); "
    "    var local = to; "
    "    var ccDigits = cc.replace(/\\D/g, ''); "
    "    if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length); "
    "    return { countryCode: cc, phoneNumber: local, type: 'Template', "
    "      template: { name: tplName, languageCode: tplLang, bodyValues: [tplSanitize(link)] } }; "
    "  } "
    "  var langObj = {}; langObj.code = tplLang; "
    "  var tpl = {}; tpl.name = tplName; tpl.language = langObj; "
    "  tpl.components = [{ type: 'body', parameters: [{ type: 'text', text: String(link).substring(0, 1024) }] }]; "
    "  return { messaging_product: 'whatsapp', to: to, type: 'template', template: tpl }; "
    "} "
    "if (useInterakt) { "
    "  var cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim(); "
    "  if (!cc.startsWith('+')) cc = '+' + cc.replace(/\\D/g, ''); "
    "  var local = to; "
    "  var ccDigits = cc.replace(/\\D/g, ''); "
    "  if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length); "
    "  return { countryCode: cc, phoneNumber: local, type: 'Text', data: { message: body.substring(0, 4096) } }; "
    "} "
    "return { messaging_product: 'whatsapp', to: to, type: 'text', text: { body: body, preview_url: true } }; "
    "})() }}"
)


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def patch_intro_video_interakt(w: dict) -> dict:
    n = _node_by_name(w, "Send Intro Video Link")
    if not n:
        return w
    p = n.setdefault("parameters", {})
    p["method"] = "POST"
    p["url"] = INTRO_URL_EXPR
    p["authentication"] = "none"
    p["sendQuery"] = False
    p["sendBody"] = True
    p["specifyBody"] = "json"
    p["jsonBody"] = INTRO_BODY_EXPR
    hdrs = p.setdefault("headerParameters", {}).setdefault("parameters", [])
    found_ct = found_auth = False
    for h in hdrs:
        if not isinstance(h, dict):
            continue
        if h.get("name") == "Content-Type":
            h["value"] = "application/json"
            found_ct = True
        if h.get("name") == "Authorization":
            h["value"] = INTRO_AUTH_EXPR
            found_auth = True
    if not found_ct:
        hdrs.append({"name": "Content-Type", "value": "application/json"})
    if not found_auth:
        hdrs.insert(0, {"name": "Authorization", "value": INTRO_AUTH_EXPR})
    n["onError"] = "continueRegularOutput"
    return w


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    wf = json.loads(path.read_text(encoding="utf-8"))
    patch_intro_video_interakt(wf)
    sys.stdout.write(json.dumps(wf))
