#!/usr/bin/env python3
"""
Add Interakt inbound webhook + outbound send support to the Vaani n8n workflow.

Inbound (paste in Interakt dashboard → Developer Settings):
  POST https://<n8n-host>/webhook/interakt-inbound

Env vars (n8n docker / .env):
  INTERAKT_API_KEY          — from app.interakt.ai/settings/developer-setting
  INTERAKT_COUNTRY_CODE     — default +91
  MESSAGING_PROVIDER        — interakt | meta | auto (default auto: Interakt if key set)

Applied by deploy-natural-vaani-reply.py after other patches.
"""

from __future__ import annotations

import json
import uuid
from copy import deepcopy

MARKER = "[ivvlyn] interakt integration"

PARSE_INTERAKT_JS = r"""const raw = $input.first()?.json || {};
const body = raw.body || raw;

const eventType = String(body.type || raw.type || '').trim();
const data = body.data || raw.data || {};

// Ignore delivery/status webhooks — Interakt requires 200 within 3s
const customerTypes = new Set(['message_received']);
if (!customerTypes.has(eventType)) {
  return [{ json: { skip: true, ack_only: true, interakt_type: eventType || 'unknown' } }];
}

const customer = data.customer || {};
const msg = data.message || {};
const traits = customer.traits || {};

const clean = (v) => String(v ?? '').trim();
const digits = (v) => clean(v).replace(/\D/g, '');

let phone = digits(customer.channel_phone_number || traits.phone || traits.phone_number || '');
if (phone.length === 10) phone = '91' + phone;

const text = clean(msg.message || '');
const name = clean(traits.name || traits.full_name || customer.name || '');

const meta = msg.meta_data || {};
const campaignId = clean(msg.campaign_id || meta.campaign_id || meta.campaignId || '');

// CTWA hints: referral metadata, campaign on first message, or ad pre-fill text
const ctwaPrefill = /\b(interested in|i am interested|i saw your ad|from your ad|please share brochure)\b/i.test(text);
const hasReferral = !!(
  meta.referral ||
  meta.source_type === 'ad' ||
  meta.ctwa ||
  meta.source === 'ad' ||
  campaignId
);

let source = 'interakt_inbound';
if (hasReferral || ctwaPrefill) source = 'ctwa_whatsapp';

let ad_project = '';
const projMatch = text.match(/interested in\s+(.+?)(?:[,#]|\.|$)/i);
if (projMatch) ad_project = clean(projMatch[1]);

const interaktMessageId = clean(msg.id || '');

return [{
  json: {
    channel: 'whatsapp',
    sid: phone,
    text,
    pid: '',
    name: name || 'WhatsApp Lead',
    source,
    ad_project,
    ctwa_detected: source === 'ctwa_whatsapp',
    messaging_provider: 'interakt',
    extra: {
      name,
      interakt_message_id: interaktMessageId,
      interakt_contact_id: clean(customer.id || ''),
      interakt_meta_data: meta,
      campaign_id: campaignId,
      messaging_provider: 'interakt',
      wamid: interaktMessageId,
    },
    raw: body,
    skip: !phone || !text,
  },
}];
"""

DETECT_CTWA_JS = r"""const ev = $input.first().json;
const b = ev.raw || ev.body || ev;
let source = ev.source || 'whatsapp_inbound';
let ad_project = ev.ad_project || '';
let referral = null;
let ctwa_detected = ev.ctwa_detected === true || source === 'ctwa_whatsapp';

// [ivvlyn] interakt ctwa hints
if (ev.messaging_provider === 'interakt' || ev.extra?.messaging_provider === 'interakt') {
  source = ev.source || 'interakt_inbound';
  if (ev.ctwa_detected || source === 'ctwa_whatsapp') {
    source = 'ctwa_whatsapp';
    ctwa_detected = true;
  }
  if (!ad_project && ev.text) {
    const m = String(ev.text).match(/interested in\s+(.+?)(?:[,#]|\.|$)/i);
    if (m) ad_project = String(m[1] || '').trim();
  }
} else {
  // Meta Cloud API referral object
  try {
    const entry = b.entry?.[0];
    const ch = entry?.changes?.[0];
    const msg = ch?.value?.messages?.[0];
    if (msg?.referral) {
      referral = msg.referral;
      source = 'ctwa_whatsapp';
      ctwa_detected = true;
      const headline = (referral.headline || '').toLowerCase();
      const srcUrl = (referral.source_url || '').toLowerCase();
      const combined = headline + ' ' + srcUrl;
      if (combined.includes('singapore') || combined.includes('ssp')) {
        ad_project = 'Singapore';
      } else if (combined.includes('provincia') || combined.includes('prov')) {
        ad_project = 'Provincia';
      } else {
        ad_project = referral.headline || '';
      }
    }
  } catch (e) { /* ignore */ }
}

return [{ json: {
  ...ev,
  source,
  ad_project,
  referral: referral ? JSON.stringify(referral) : '',
  ctwa_detected,
} }];
"""

ROUTE_WA_NUMBER_JS = r"""const ev = $input.first().json;

// Interakt owns the WhatsApp pipe — always route to Vaani (skip old-number gate)
if (ev.messaging_provider === 'interakt' || ev.extra?.messaging_provider === 'interakt') {
  return [{ json: {
    ...ev,
    number_type: 'vaani_number',
    incoming_phone_id: 'interakt',
  } }];
}

const newNumberId = $env.SSP_NEW_WA_PHONE_ID || '';
const oldNumberId = $env.SSP_OLD_WA_PHONE_ID || '';
const incomingPhoneId = ev.extra?.phone_number_id || ev.phone_number_id || '';

let numberType = 'unknown';
if (newNumberId && incomingPhoneId === newNumberId) {
  numberType = 'vaani_number';
} else if (oldNumberId && incomingPhoneId === oldNumberId) {
  numberType = 'old_interakt_number';
} else if (!newNumberId) {
  numberType = 'vaani_number';
}

return [{ json: {
  ...ev,
  number_type: numberType,
  incoming_phone_id: incomingPhoneId,
} }];
"""

INBOUND_EVENT_HELPER = r"""const ev = (() => {
  try {
    const j = $('Parse Interakt Inbound').first().json;
    if (j && j.messaging_provider === 'interakt') return j;
  } catch (e) { /* not interakt path */ }
  return $('Identify Event').first().json;
})();"""

PREP_EXISTING_JS = (
    INBOUND_EVENT_HELPER
    + r"""
const norm = $('Normalize Lead Lookup').first().json;
const lead = (norm && norm.leadRow) || {};
const wamid = (ev.extra && ev.extra.wamid) ? String(ev.extra.wamid) : '';
const src = ev.source || 'whatsapp_inbound';
return [{ json: {
  channel: ev.channel,
  senderId: ev.sid,
  text: ev.text,
  extra: ev.extra,
  source: src,
  existingLead: lead,
  lead_id: lead.lead_id || '',
  client_id: lead.client_id || '',
  instagram_psid: ev.channel.startsWith('instagram') ? ev.sid : '',
  facebook_psid: ev.channel.startsWith('facebook') ? ev.sid : '',
  message_body: ev.text,
  comment_id: ev.extra?.comment_id || '',
  whatsapp_message_id: wamid,
  message_id: wamid,
  phone: ev.channel === 'whatsapp' ? ev.sid : (lead.phone || ''),
  messaging_provider: ev.messaging_provider || '',
} }];
"""
)

PREP_NEW_JS = (
    INBOUND_EVENT_HELPER
    + r"""
const isIG = ev.channel.startsWith('instagram');
const isFB = ev.channel.startsWith('facebook');
const isWA = ev.channel === 'whatsapp';
let phone = '';
if (isWA) {
  let d = String(ev.sid || '').replace(/\D/g, '');
  if (d.length === 10) d = '91' + d;
  phone = d;
}
const src = ev.source || (isWA ? 'interakt_inbound' : 'meta_router');
const displayName = ev.name || (isWA ? 'WhatsApp Lead' : 'Social Media Lead');
return [{ json: {
  channel: ev.channel,
  senderId: ev.sid,
  text: ev.text,
  extra: ev.extra,
  source: src,
  name: displayName,
  message: ev.text,
  phone,
  email: ev.extra?.email || '',
  instagram_psid: isIG ? ev.sid : '',
  facebook_psid: isFB ? ev.sid : '',
  preferred_channel: ev.channel,
  comment_id: ev.extra?.comment_id || '',
  primary_project_name: ev.ad_project || '',
  property_interest: ev.ad_project || '',
  messaging_provider: ev.messaging_provider || '',
} }];
"""
)

# Shared JS: pick Interakt vs Meta Graph for outbound WhatsApp
USE_INTERAKT_JS = (
    "(function(){ "
    "var prov = String($env.MESSAGING_PROVIDER || 'auto').toLowerCase(); "
    "var iKey = String($env.INTERAKT_API_KEY || '').trim(); "
    "var mTok = String($env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim(); "
    "if (prov === 'meta') return false; "
    "if (prov === 'interakt') return !!iKey; "
    "return !!iKey; "
    "})()"
)

INTERAKT_SEND_URL = "https://api.interakt.ai/v1/public/message/"

INTERAKT_AUTH = (
    "={{ 'Basic ' + String($env.INTERAKT_API_KEY || '').trim().replace(/[\\r\\n\\t ]+/g, '') }}"
)

def _interakt_helpers_js() -> str:
    import importlib.util
    import re as _re
    from pathlib import Path

    path = Path(__file__).resolve().parent / "vaani_voice_js.py"
    spec = importlib.util.spec_from_file_location("vaani_voice_js", path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return _re.sub(r"\$(\d)", r"$$\1", mod.VAANI_VOICE_HELPERS_JS)


INTERAKT_LEAD_CAPTURE_BODY = (
    "={{ (function(){ "
    + _interakt_helpers_js()
    + f"var useInterakt = {USE_INTERAKT_JS}; "
    "var nm = String($json.name || $json.lead_name || '').trim(); "
    "var msg = polishVaaniMessage(String($json.wa_message_text || '').trim(), nm); "
    "var rawTo = String($json.wa_to || $json.phone || $json.phone_number || '').trim(); "
    "var digits = rawTo.replace(/\\D/g, ''); "
    "if (digits.length === 10) digits = '91' + digits; "
    "if (!digits) throw new Error('wa_send_missing_to'); "
    "if (useInterakt) { "
    "  var cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim(); "
    "  if (!cc.startsWith('+')) cc = '+' + cc.replace(/\\D/g, ''); "
    "  var local = digits; "
    "  var ccDigits = cc.replace(/\\D/g, ''); "
    "  if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length); "
    "  var tpl = String($json.whatsapp_template_name || $env.INTERAKT_INIT_TEMPLATE_NAME || $env.SSP_WA_INIT_TEMPLATE_NAME || '').trim(); "
    "  var stage = String($json.stage || '').toLowerCase(); "
    "  var isFirst = !stage || stage === 'new' || stage === 'new_lead'; "
    "  if (isFirst && tpl) { "
    "    return { countryCode: cc, phoneNumber: local, type: 'Template', "
    "      template: { name: tpl, languageCode: String($env.INTERAKT_TEMPLATE_LANG || 'en').trim(), bodyValues: [msg.substring(0, 900)] } }; "
    "  } "
    "  return { countryCode: cc, phoneNumber: local, type: 'Text', message: msg.substring(0, 4096) }; "
    "} "
    "var inner = {}; inner.body = msg; "
    "var to = digits; "
    "var stage2 = String($json.stage || '').toLowerCase(); "
    "var isFirstTouch = !stage2 || stage2 === 'new' || stage2 === 'new_lead'; "
    "var templateName = String($json.whatsapp_template_name || $env.SSP_WA_INIT_TEMPLATE_NAME || '').trim(); "
    "var o = {}; o.messaging_product = 'whatsapp'; o.to = to; "
    "if (isFirstTouch && templateName) { "
    "  o.type = 'template'; "
    "  o.template = { name: templateName, language: { code: String($env.SSP_WA_TEMPLATE_LANG || 'en_US').trim() } }; "
    "} else { o.type = 'text'; o.text = inner; } "
    "return o; "
    "})() }}"
)

INTERAKT_REPLY_BODY = (
    "={{ (function(){ "
    f"var useInterakt = {USE_INTERAKT_JS}; "
    "var ext = $('Extract Phone Number').first().json || {}; "
    "var raw = String($json.phone || ext.phone || ext.clean_phone || '').trim(); "
    "var digits = raw.replace(/\\D/g, ''); "
    "if (digits.length === 10) digits = '91' + digits; "
    "var msg = String($json.reply_text || '').trim(); "
    "if (!msg || /^\\[claude_error\\]/i.test(msg) || /\\boverload|overloaded|529\\b/i.test(msg)) "
    "  msg = 'Thank you for your message. I am checking details and will reply in a moment.'; "
    "if (msg.length > 4096) msg = msg.substring(0, 4096); "
    "if (!digits) throw new Error('wa_send_missing_to'); "
    "if (useInterakt) { "
    "  var cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim(); "
    "  if (!cc.startsWith('+')) cc = '+' + cc.replace(/\\D/g, ''); "
    "  var local = digits; "
    "  var ccDigits = cc.replace(/\\D/g, ''); "
    "  if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length); "
    "  return { countryCode: cc, phoneNumber: local, type: 'Text', message: msg }; "
    "} "
    "var inner = {}; inner.body = msg; "
    "var o = {}; o.messaging_product = 'whatsapp'; o.to = digits; o.type = 'text'; o.text = inner; "
    "return o; "
    "})() }}"
)

INTERAKT_SEND_URL_EXPR = (
    "={{ (function(){ "
    f"if ({USE_INTERAKT_JS}) return '{INTERAKT_SEND_URL}'; "
    "var id = ''; "
    "try { id = String($('Clean Client Config').first().json.whatsapp_phone_id || '').trim(); } catch (e) {} "
    "if (!id) id = String($env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim(); "
    "return 'https://graph.facebook.com/v18.0/' + id + '/messages'; "
    "})() }}"
)

INTERAKT_REPLY_URL_EXPR = (
    "={{ (function(){ "
    f"if ({USE_INTERAKT_JS}) return '{INTERAKT_SEND_URL}'; "
    "var id = ''; "
    "try { id = String($('Clean Client Config').first().json.whatsapp_phone_id || '').trim(); } catch (e) {} "
    "if (!id) { try { var cj=$('Fetch Client Config 1').first().json; var c=Array.isArray(cj)?(cj[0]||{}):(cj||{}); id=String(c.whatsapp_phone_id||'').trim(); } catch(e2){} } "
    "if (!id) id = String($env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim(); "
    "return 'https://graph.facebook.com/v18.0/' + id + '/messages'; "
    "})() }}"
)

INTERAKT_AUTH_EXPR = (
    "={{ (function(){ "
    f"if ({USE_INTERAKT_JS}) return 'Basic ' + String($env.INTERAKT_API_KEY || '').trim().replace(/[\\r\\n\\t ]+/g, ''); "
    "var t = ''; "
    "try { t = String($('Clean Client Config').first().json.whatsapp_access_token || '').trim(); } catch (e) {} "
    "if (!t) { try { var cj=$('Fetch Client Config 1').first().json; var c=Array.isArray(cj)?(cj[0]||{}):(cj||{}); t=String(c.whatsapp_access_token||'').trim(); } catch(e2){} } "
    "if (!t) t = String($env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim(); "
    "return 'Bearer ' + t.replace(/[\\r\\n\\t \\u00a0]+/g, ''); "
    "})() }}"
)


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def _set_js(w: dict, name: str, js: str) -> bool:
    n = _node_by_name(w, name)
    if not n:
        return False
    n.setdefault("parameters", {})["jsCode"] = js
    return True


def _ensure_interakt_nodes(w: dict) -> None:
    if _node_by_name(w, "Webhook - Interakt Inbound"):
        return

    wh_id = str(uuid.uuid4())
    parse_id = str(uuid.uuid4())
    respond_id = str(uuid.uuid4())
    skip_if_id = str(uuid.uuid4())
    noop_id = str(uuid.uuid4())
    note_id = str(uuid.uuid4())

    nodes = w.setdefault("nodes", [])
    nodes.extend(
        [
            {
                "parameters": {
                    "httpMethod": "POST",
                    "path": "interakt-inbound",
                    "responseMode": "responseNode",
                    "options": {},
                },
                "id": wh_id,
                "name": "Webhook - Interakt Inbound",
                "type": "n8n-nodes-base.webhook",
                "typeVersion": 2.1,
                "position": [-912, 7400],
                "webhookId": str(uuid.uuid4()),
            },
            {
                "parameters": {"jsCode": PARSE_INTERAKT_JS},
                "id": parse_id,
                "name": "Parse Interakt Inbound",
                "type": "n8n-nodes-base.code",
                "typeVersion": 2,
                "position": [-672, 7400],
            },
            {
                "parameters": {
                    "respondWith": "json",
                    "responseBody": '={{ JSON.stringify({ ok: true, received: true }) }}',
                    "options": {"responseCode": 200},
                },
                "id": respond_id,
                "name": "Respond Interakt OK",
                "type": "n8n-nodes-base.respondToWebhook",
                "typeVersion": 1.1,
                "position": [-448, 7280],
            },
            {
                "parameters": {
                    "conditions": {
                        "options": {
                            "caseSensitive": False,
                            "leftValue": "",
                            "typeValidation": "loose",
                            "version": 1,
                        },
                        "conditions": [
                            {
                                "id": str(uuid.uuid4()),
                                "leftValue": "={{ $json.skip }}",
                                "operator": {"type": "boolean", "operation": "true"},
                            }
                        ],
                        "combinator": "and",
                    },
                    "options": {},
                },
                "id": skip_if_id,
                "name": "Skip Interakt Unknown",
                "type": "n8n-nodes-base.if",
                "typeVersion": 2.3,
                "position": [-448, 7520],
            },
            {
                "parameters": {},
                "id": noop_id,
                "name": "NoOp - Interakt Skip",
                "type": "n8n-nodes-base.noOp",
                "typeVersion": 1,
                "position": [-224, 7424],
            },
            {
                "parameters": {
                    "content": (
                        f"📲 INTERAKT INBOUND {MARKER}\n\n"
                        "Paste in Interakt → Settings → Developer → Webhook URL:\n"
                        "  https://n8n.ivvlin.com/webhook/interakt-inbound\n\n"
                        "Env: INTERAKT_API_KEY, INTERAKT_COUNTRY_CODE (+91), MESSAGING_PROVIDER=interakt\n\n"
                        "Flow: message_received → CTWA detect → same router as Meta WhatsApp.\n"
                        "Outbound: Send WA nodes use Interakt /v1/public/message/ when key is set."
                    ),
                    "height": 220,
                    "width": 420,
                },
                "id": note_id,
                "name": "📲 Interakt Setup",
                "type": "n8n-nodes-base.stickyNote",
                "typeVersion": 1,
                "position": [-960, 7120],
            },
        ]
    )

    con = w.setdefault("connections", {})
    con["Webhook - Interakt Inbound"] = {
        "main": [[{"node": "Parse Interakt Inbound", "type": "main", "index": 0}]]
    }
    con["Parse Interakt Inbound"] = {
        "main": [
            [
                {"node": "Respond Interakt OK", "type": "main", "index": 0},
                {"node": "Skip Interakt Unknown", "type": "main", "index": 0},
            ]
        ]
    }
    con["Skip Interakt Unknown"] = {
        "main": [
            [{"node": "NoOp - Interakt Skip", "type": "main", "index": 0}],
            [{"node": "Detect CTWA Source", "type": "main", "index": 0}],
        ]
    }


def _patch_send_node(w: dict, name: str, url_expr: str, auth_expr: str, body_expr: str) -> bool:
    n = _node_by_name(w, name)
    if not n:
        return False
    p = n.setdefault("parameters", {})
    p["method"] = "POST"
    p["url"] = url_expr
    p["authentication"] = "none"
    p["sendQuery"] = False
    p["sendBody"] = True
    p["specifyBody"] = "json"
    p["jsonBody"] = body_expr
    hdrs = p.setdefault("headerParameters", {}).setdefault("parameters", [])
    found_ct = found_auth = False
    for h in hdrs:
        if not isinstance(h, dict):
            continue
        if h.get("name") == "Content-Type":
            h["value"] = "application/json"
            found_ct = True
        if h.get("name") == "Authorization":
            h["value"] = auth_expr
            found_auth = True
    if not found_ct:
        hdrs.append({"name": "Content-Type", "value": "application/json"})
    if not found_auth:
        hdrs.insert(0, {"name": "Authorization", "value": auth_expr})
    n["onError"] = "continueRegularOutput"
    return True


def patch_interakt_integration(w: dict) -> dict:
    """Idempotent Interakt inbound + outbound patches."""
    _ensure_interakt_nodes(w)

    parse_node = _node_by_name(w, "Parse Interakt Inbound")
    if parse_node and MARKER not in (parse_node.get("parameters") or {}).get("jsCode", ""):
        parse_node["parameters"]["jsCode"] = (
            f"// {MARKER}\n" + PARSE_INTERAKT_JS
        )

    _set_js(w, "Detect CTWA Source", DETECT_CTWA_JS)
    _set_js(w, "Route by WhatsApp Number", ROUTE_WA_NUMBER_JS)
    _set_js(w, "Prep Existing Payload", PREP_EXISTING_JS)
    _set_js(w, "Prep New Lead Payload", PREP_NEW_JS)

    _patch_send_node(
        w,
        "Send WhatsApp to Lead",
        INTERAKT_SEND_URL_EXPR,
        INTERAKT_AUTH_EXPR,
        INTERAKT_LEAD_CAPTURE_BODY,
    )
    _patch_send_node(
        w,
        "Send Enhanced WA Reply",
        INTERAKT_REPLY_URL_EXPR,
        INTERAKT_AUTH_EXPR,
        INTERAKT_REPLY_BODY,
    )

    return w


def main() -> None:
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    patch_interakt_integration(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
