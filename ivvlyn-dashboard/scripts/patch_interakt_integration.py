#!/usr/bin/env python3
"""
Add Interakt inbound webhook + outbound send support to the Vaani n8n workflow.

Inbound (paste in Interakt dashboard → Developer Settings):
  POST https://<n8n-host>/webhook/interakt-inbound

Env vars (n8n docker / .env):
  INTERAKT_API_KEY          — from app.interakt.ai/settings/developer-setting
  INTERAKT_WEBHOOK_SECRET   — Interakt webhook HMAC secret (for Meta leadgen → Zoho signing)
  INTERAKT_COUNTRY_CODE     — default +91
  MESSAGING_PROVIDER        — interakt | meta | auto (default auto: Interakt if key set)
  ZOHO_INTERAKT_WEBHOOK_URL — existing Zoho Interakt hook (default bothooks placeholder)

Interakt dashboard → single webhook URL → n8n middleware:
  POST https://<n8n-host>/webhook/interakt-inbound
  n8n forwards raw payload to Zoho, then Vaani path (CTWA gate unchanged).

Applied by deploy-natural-vaani-reply.py after other patches.
"""

from __future__ import annotations

import json
import uuid
from copy import deepcopy
from pathlib import Path

MARKER = "[ivvlyn] interakt integration"
ZOHO_MARKER = "[ivvlyn] zoho webhook-only v7"
ZOHO_DEFAULT_URL = "https://bothooks.legal251.in/lgapp/sarthakZohoCrmScript29000.php"

_RESOLVE_JS = (Path(__file__).resolve().parent / "ctwa_project_resolve.js").read_text(encoding="utf-8")

PREP_ZOHO_FORWARD_JS = rf"""// {ZOHO_MARKER}
{_RESOLVE_JS}

function webhookRawBody(item) {{
  const raw = item.json || {{}};
  const bin = item.binary?.data?.data;
  if (bin) {{
    try {{
      if (typeof Buffer !== 'undefined') {{
        const s = Buffer.from(bin, 'base64').toString('utf8');
        if (s.trim()) return s;
      }}
      const decoded = atob(bin);
      const bytes = new Uint8Array(decoded.length);
      for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
      const s = new TextDecoder().decode(bytes);
      if (s.trim()) return s;
    }} catch (e) {{}}
  }}
  const b = raw.body;
  if (typeof b === 'string' && b.trim()) return b;
  return '';
}}

const rawItem = $('Webhook - Interakt Inbound').first();
const raw = rawItem.json || {{}};
const parsed = $('Parse Interakt Inbound').first().json || {{}};
const headers = raw.headers || {{}};
const sig = String(
  headers['interakt-signature'] || headers['Interakt-Signature'] || headers['INTERAKT-SIGNATURE'] || ''
).trim();
const url = String('{ZOHO_DEFAULT_URL}').trim();

// CRITICAL: forward exact raw body bytes — mutating JSON invalidates Interakt-Signature.
const rawStr = webhookRawBody(rawItem);
let zohoBody;
let bodyIsString = false;
if (rawStr) {{
  zohoBody = rawStr;
  bodyIsString = true;
}} else {{
  zohoBody = raw.body ?? raw;
  bodyIsString = typeof zohoBody === 'string' && zohoBody.trim().length > 0;
}}

const project = resolveCtwaProjectDisplay({{
  text: parsed.text || '',
  message: parsed.text || '',
  ad_project: parsed.ad_project || '',
  primary_project_name: parsed.ad_project || '',
}});

return [{{ json: {{
  zoho_url: url,
  zoho_body: zohoBody,
  zoho_body_is_string: bodyIsString,
  interakt_signature: sig,
  ivvlyn_project: project || '',
}} }}];
"""

ZOHO_FORWARD_HTTP_JS = rf"""// {ZOHO_MARKER} http
const prep = $input.first().json || {{}};
const url = String(prep.zoho_url || '').trim();
const sig = String(prep.interakt_signature || '').trim();
const project = String(prep.ivvlyn_project || '').trim();

if (!url) {{
  return [{{ json: {{ zoho_forward_ok: false, error: 'zoho_forward_missing_url' }} }}];
}}
if (!sig) {{
  return [{{ json: {{ zoho_forward_ok: false, error: 'missing_interakt_signature', skipped: true }} }}];
}}

const headers = {{
  'Content-Type': 'application/json',
  'Interakt-Signature': sig,
}};
if (project) headers['X-Ivvlyn-Project'] = project;

const req = {{ method: 'POST', url, headers, timeout: 15000 }};
if (prep.zoho_body_is_string && typeof prep.zoho_body === 'string') {{
  req.body = prep.zoho_body;
}} else {{
  req.body = prep.zoho_body || {{}};
  req.json = true;
}}

try {{
  const out = await this.helpers.httpRequest(req);
  const ok = out?.status !== 'error' && out?.message !== 'Invalid webhook signature';
  return [{{ json: {{ ...out, zoho_forward_ok: ok, zoho_url: url, ivvlyn_project: project, zoho_via: 'bothooks' }} }}];
}} catch (e) {{
  const msg = e?.response?.body || e?.message || String(e);
  return [{{ json: {{ zoho_forward_ok: false, error: msg, zoho_url: url, ivvlyn_project: project, zoho_via: 'bothooks' }} }}];
}}
"""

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
if (phone.length === 11 && phone.startsWith('1') && /^[6-9]\d{9}$/.test(phone.slice(1))) phone = phone.slice(1);
if (phone.length === 13 && phone.startsWith('911') && /^[6-9]\d{9}$/.test(phone.slice(3))) phone = '91' + phone.slice(3);
if (phone.length === 10 && /^[6-9]/.test(phone)) phone = '91' + phone;

const text = clean(msg.message || '');
const name = clean(traits.name || traits.full_name || customer.name || '');

const meta = msg.meta_data || {};
const campaignId = clean(msg.campaign_id || meta.campaign_id || meta.campaignId || '');

// CTWA hints: referral metadata, campaign on first message, or ad pre-fill text
const ctwaPrefill = /\b(interested in|intrested in|i am interested|i saw your ad|from your ad|please share brochure)\b/i.test(text);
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
const projMatch = text.match(/(?:interested|intrested)\s+in\s+(.+?)(?:[,#]|\.|$)/i);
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
    interakt_message_id: interaktMessageId,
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
    const m = String(ev.text).match(/(?:interested|intrested)\s+in\s+(.+?)(?:[,#]|\.|$)/i);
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
const routed = (() => {
  try { return $('Vaani Engagement Router').first().json || {}; } catch (e) { return {}; }
})();
const wamid = (ev.extra && ev.extra.wamid) ? String(ev.extra.wamid) : '';
const src = ev.source || routed.source || 'whatsapp_inbound';
const project = routed.primary_project_name || routed.ad_project || ev.ad_project || '';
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
  ctwa_matched: !!routed.ctwa_matched,
  ctwa_project_slug: routed.ctwa_project_slug || '',
  ad_project: project,
  primary_project_name: project,
  property_interest: project || lead.property_interest || lead.primary_project_name || '',
  vaani_gate_reason: routed.vaani_gate_reason || '',
} }];
"""
)

PREP_NEW_JS = (
    INBOUND_EVENT_HELPER
    + r"""
const routed = (() => {
  try { return $('Vaani Engagement Router').first().json || {}; } catch (e) { return {}; }
})();
const isIG = ev.channel.startsWith('instagram');
const isFB = ev.channel.startsWith('facebook');
const isWA = ev.channel === 'whatsapp';
let phone = '';
if (isWA) {
  let d = String(ev.sid || '').replace(/\D/g, '');
  if (d.length === 10) d = '91' + d;
  phone = d;
}
const src = routed.source || ev.source || (isWA ? 'interakt_inbound' : 'meta_router');
const displayName = ev.name || routed.name || (isWA ? 'WhatsApp Lead' : 'Social Media Lead');
const project = routed.primary_project_name || routed.ad_project || ev.ad_project || '';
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
  primary_project_name: project,
  property_interest: project,
  ad_project: project,
  ctwa_matched: !!routed.ctwa_matched,
  ctwa_project_slug: routed.ctwa_project_slug || '',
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
    "if (digits.length === 11 && digits.startsWith('1') && /^[6-9]\\d{9}$/.test(digits.slice(1))) digits = digits.slice(1); "
    "if (digits.length === 13 && digits.startsWith('911') && /^[6-9]\\d{9}$/.test(digits.slice(3))) digits = '91' + digits.slice(3); "
    "if (digits.length === 10 && /^[6-9]/.test(digits)) digits = '91' + digits; "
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
    "  var useTpl = isFirst && tpl && msg.indexOf('\\n') < 0 && msg.length <= 180; "
    "  if (useTpl) { "
    "    return { countryCode: cc, phoneNumber: local, type: 'Template', "
    "      template: { name: tpl, languageCode: String($env.INTERAKT_TEMPLATE_LANG || 'en').trim(), bodyValues: [msg.substring(0, 900)] } }; "
    "  } "
    "  return { countryCode: cc, phoneNumber: local, type: 'Text', data: { message: msg.substring(0, 4096) } }; "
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
    + _interakt_helpers_js()
    + f"var useInterakt = {USE_INTERAKT_JS}; "
    "var ext = $('Extract Phone Number').first().json || {}; "
    "var raw = String($json.phone || ext.phone || ext.clean_phone || '').trim(); "
    "var digits = raw.replace(/\\D/g, ''); "
    "if (digits.length === 11 && digits.startsWith('1') && /^[6-9]\\d{9}$/.test(digits.slice(1))) digits = digits.slice(1); "
    "if (digits.length === 13 && digits.startsWith('911') && /^[6-9]\\d{9}$/.test(digits.slice(3))) digits = '91' + digits.slice(3); "
    "if (digits.length === 10 && /^[6-9]/.test(digits)) digits = '91' + digits; "
    "var msg = String(($('Parse Enhanced Reply').first().json || {}).reply_text || $json.reply_text || '').trim(); "
    "if (!msg || /^\\[claude_error\\]/i.test(msg) || /\\boverload|overloaded|529\\b/i.test(msg)) "
    "  msg = 'Thank you for your message. I am checking details and will reply in a moment.'; "
    "msg = structureWhatsAppProse(msg); "
    "msg = msg.replace(/\\$\\d+/g, ''); "
    "if (msg.length > 4096) msg = msg.substring(0, 4096); "
    "if (!digits) throw new Error('wa_send_missing_to'); "
    "if (useInterakt) { "
    "  var cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim(); "
    "  if (!cc.startsWith('+')) cc = '+' + cc.replace(/\\D/g, ''); "
    "  var local = digits; "
    "  var ccDigits = cc.replace(/\\D/g, ''); "
    "  if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length); "
    "  return { countryCode: cc, phoneNumber: local, type: 'Text', data: { message: msg } }; "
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


def _ensure_prep_zoho_node(w: dict, wh_pos: list) -> None:
    prep_name = "Prep Zoho Forward"
    px, py = wh_pos[0] + 90, wh_pos[1] - 200
    existing = _node_by_name(w, prep_name)
    if existing:
        existing.setdefault("parameters", {})["jsCode"] = PREP_ZOHO_FORWARD_JS
        return
    w.setdefault("nodes", []).append(
        {
            "parameters": {"jsCode": PREP_ZOHO_FORWARD_JS},
            "id": str(uuid.uuid4()),
            "name": prep_name,
            "type": "n8n-nodes-base.code",
            "typeVersion": 2,
            "position": [px, py],
        }
    )


def _ensure_zoho_forward_node(w: dict) -> None:
    """Parallel forward of raw Interakt payload to legacy Zoho webhook (Option A middleware)."""
    wh = _node_by_name(w, "Webhook - Interakt Inbound")
    if not wh:
        return

    pos = wh.get("position") or [-912, 7400]
    _ensure_prep_zoho_node(w, pos)

    node_name = "Forward to Zoho"
    existing = _node_by_name(w, node_name)
    zx, zy = pos[0] + 180, pos[1] - 200

    if existing:
        existing["type"] = "n8n-nodes-base.code"
        existing["typeVersion"] = 2
        existing["parameters"] = {"jsCode": ZOHO_FORWARD_HTTP_JS}
        existing["onError"] = "continueRegularOutput"
        existing["position"] = [zx, zy]
    else:
        w.setdefault("nodes", []).append(
            {
                "parameters": {"jsCode": ZOHO_FORWARD_HTTP_JS},
                "id": str(uuid.uuid4()),
                "name": node_name,
                "type": "n8n-nodes-base.code",
                "typeVersion": 2,
                "position": [zx, zy],
                "onError": "continueRegularOutput",
            }
        )

    con = w.setdefault("connections", {})
    wh_out = con.setdefault("Webhook - Interakt Inbound", {}).setdefault("main", [[]])[0]
    wh_out[:] = [
        e
        for e in wh_out
        if isinstance(e, dict) and e.get("node") not in ("Forward to Zoho", "Prep Zoho Forward")
    ]
    targets = {e.get("node") for e in wh_out if isinstance(e, dict)}
    if "Parse Interakt Inbound" not in targets:
        wh_out.append({"node": "Parse Interakt Inbound", "type": "main", "index": 0})

    parse_out = con.setdefault("Parse Interakt Inbound", {}).setdefault("main", [[]])[0]
    parse_targets = {e.get("node") for e in parse_out if isinstance(e, dict)}
    if "Prep Zoho Forward" not in parse_targets:
        parse_out.insert(0, {"node": "Prep Zoho Forward", "type": "main", "index": 0})
    if "Skip Interakt Unknown" not in parse_targets:
        parse_out.append({"node": "Skip Interakt Unknown", "type": "main", "index": 0})

    con["Prep Zoho Forward"] = {
        "main": [[{"node": "Forward to Zoho", "type": "main", "index": 0}]]
    }

    note = _node_by_name(w, "📲 Interakt Setup")
    if note:
        content = (note.get("parameters") or {}).get("content") or ""
        if ZOHO_MARKER not in content:
            note["parameters"]["content"] = (
                f"📲 INTERAKT MIDDLEWARE {MARKER}\n\n"
                f"{ZOHO_MARKER}\n\n"
                "Interakt → paste ONE webhook URL:\n"
                "  https://n8n.ivvlin.com/webhook/interakt-inbound\n\n"
                "n8n branches:\n"
                "  1) Forward raw payload → Zoho (ZOHO_INTERAKT_WEBHOOK_URL)\n"
                "  2) Parse → CTWA gate → Vaani (existing leads + CTWA only)\n\n"
                "Env: INTERAKT_API_KEY, INTERAKT_COUNTRY_CODE (+91),\n"
                "  MESSAGING_PROVIDER=interakt,\n"
                f"  ZOHO_INTERAKT_WEBHOOK_URL (default {ZOHO_DEFAULT_URL})\n\n"
                "Outbound: Interakt /v1/public/message/ when key is set."
            )
            note["parameters"]["height"] = 300
            note["parameters"]["width"] = 440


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
                    "options": {"rawBody": True},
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
                        f"📲 INTERAKT MIDDLEWARE {MARKER}\n\n"
                        f"{ZOHO_MARKER}\n\n"
                        "Interakt → paste ONE webhook URL:\n"
                        "  https://n8n.ivvlin.com/webhook/interakt-inbound\n\n"
                        "n8n branches:\n"
                        "  1) Forward raw payload → Zoho (ZOHO_INTERAKT_WEBHOOK_URL)\n"
                        "  2) Parse → CTWA gate → Vaani (existing leads + CTWA only)\n\n"
                        "Env: INTERAKT_API_KEY, INTERAKT_COUNTRY_CODE (+91),\n"
                        "  MESSAGING_PROVIDER=interakt,\n"
                        f"  ZOHO_INTERAKT_WEBHOOK_URL (default {ZOHO_DEFAULT_URL})\n\n"
                        "Outbound: Interakt /v1/public/message/ when key is set."
                    ),
                    "height": 300,
                    "width": 440,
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
                {"node": "Prep Zoho Forward", "type": "main", "index": 0},
                {"node": "Respond Interakt OK", "type": "main", "index": 0},
                {"node": "Skip Interakt Unknown", "type": "main", "index": 0},
            ]
        ]
    }
    con["Prep Zoho Forward"] = {
        "main": [[{"node": "Forward to Zoho", "type": "main", "index": 0}]]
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
    _ensure_zoho_forward_node(w)

    wh = _node_by_name(w, "Webhook - Interakt Inbound")
    if wh:
        wh.setdefault("parameters", {}).setdefault("options", {})["rawBody"] = True

    parse_node = _node_by_name(w, "Parse Interakt Inbound")
    if parse_node and MARKER not in (parse_node.get("parameters") or {}).get("jsCode", ""):
        parse_node["parameters"]["jsCode"] = (
            f"// {MARKER}\n" + PARSE_INTERAKT_JS
        )

    _set_js(w, "Detect CTWA Source", DETECT_CTWA_JS)
    _set_js(w, "Route by WhatsApp Number", ROUTE_WA_NUMBER_JS)
    _set_js(w, "Prep Existing Payload", PREP_EXISTING_JS)
    _set_js(w, "Prep New Lead Payload", PREP_NEW_JS)

    # Send WhatsApp to Lead: welcome path patched by patch_whatsapp_templates._patch_welcome_send
    # (must read Prepare WA Request after intro video — not $json from Graph response).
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
