#!/usr/bin/env python3
"""Harden the Lead Capture branch without touching unrelated workflow sections."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any


SAFE_AUTH_EXPR = """={{ (function(){
  if ((function(){
    var prov = String($env.MESSAGING_PROVIDER || 'auto').toLowerCase();
    var iKey = String($env.INTERAKT_API_KEY || '').trim();
    if (prov === 'meta') return false;
    if (prov === 'interakt') return !!iKey;
    return !!iKey;
  })()) return 'Basic ' + String($env.INTERAKT_API_KEY || '').trim().replace(/[\\r\\n\\t ]+/g, '');
  var t = '';
  try {
    var cc = $('Clean Client Config').first().json;
    var c = Array.isArray(cc) ? (cc[0] || {}) : (cc || {});
    t = String(c.whatsapp_access_token || '').replace(/[\\r\\n\\t ]+/g, '');
  } catch (e) {}
  if (!t) {
    try {
      var j = $('Fetch Client Config 1').first().json;
      var c2 = Array.isArray(j) ? (j[0] || {}) : (j || {});
      t = String(c2.whatsapp_access_token || '').replace(/[\\r\\n\\t ]+/g, '');
    } catch (e2) {}
  }
  return 'Bearer ' + t;
})() }}"""


def _node(w: dict[str, Any], name: str) -> dict[str, Any]:
    hits = [n for n in w.get("nodes", []) if n.get("name") == name]
    if not hits:
        raise SystemExit(f"missing node: {name}")
    if len(hits) > 1:
        raise SystemExit(f"duplicate node name not supported: {name}")
    return hits[0]


def _header_params(node: dict[str, Any]) -> list[dict[str, str]]:
    params = node.setdefault("parameters", {})
    hp = params.setdefault("headerParameters", {})
    return hp.setdefault("parameters", [])


def _set_auth_header(node: dict[str, Any]) -> None:
    headers = _header_params(node)
    for h in headers:
        if h.get("name") == "Authorization":
            h["value"] = SAFE_AUTH_EXPR
            return
    headers.insert(0, {"name": "Authorization", "value": SAFE_AUTH_EXPR})


def _patch_if_phone(node: dict[str, Any]) -> None:
    conds = (
        node.setdefault("parameters", {})
        .setdefault("conditions", {})
        .setdefault("conditions", [])
    )
    if not conds:
        raise SystemExit("If node has no conditions")
    conds[0]["leftValue"] = "={{ (($json.phone || '') + '').trim() }}"
    conds[0]["rightValue"] = ""
    conds[0]["operator"] = {"type": "string", "operation": "notEquals"}


NORMALIZE_FIX = """  if (digits.length === 11 && digits.startsWith('1') && /^[6-9]\\d{9}$/.test(digits.slice(1))) digits = digits.slice(1);
  if (digits.length === 13 && digits.startsWith('911') && /^[6-9]\\d{9}$/.test(digits.slice(3))) digits = '91' + digits.slice(3);
  if (digits.length === 14 && digits.startsWith('9191')) digits = digits.slice(2);
"""


def _patch_normalize_code(node: dict[str, Any]) -> None:
    js = node.setdefault("parameters", {}).get("jsCode", "")
    needle = "  if (digits.length === 10 && /^[6-9]/.test(digits)) digits = '91' + digits;\n"
    if NORMALIZE_FIX.strip() not in js:
        js = js.replace(needle, needle + NORMALIZE_FIX)
    node["parameters"]["jsCode"] = js


def _patch_dedup_code(node: dict[str, Any]) -> None:
    js = node.setdefault("parameters", {}).get("jsCode", "")
    old = "  const phone = String(ctx.phone || '').replace(/\\D/g, '');\n"
    new = (
        "  let phone = String(ctx.phone || '').replace(/\\D/g, '');\n"
        "  if (phone.length === 11 && phone.startsWith('1') && /^[6-9]\\d{9}$/.test(phone.slice(1))) phone = phone.slice(1);\n"
        "  if (phone.length === 13 && phone.startsWith('911') && /^[6-9]\\d{9}$/.test(phone.slice(3))) phone = '91' + phone.slice(3);\n"
        "  if (phone.length === 14 && phone.startsWith('9191')) phone = phone.slice(2);\n"
        "  if (phone.length === 10 && /^[6-9]/.test(phone)) phone = '91' + phone;\n"
    )
    if old in js and "phone.length === 14 && phone.startsWith('9191')" not in js:
        js = js.replace(old, new)
    node["parameters"]["jsCode"] = js


BROCHURE_SEND_JS = r"""function cfg() {
  let cj = null;
  try { cj = $('Clean Client Config').first().json; } catch (e) {}
  if (!cj) { try { cj = $('Fetch Client Config 1').first().json; } catch (e2) { cj = null; } }
  const c = Array.isArray(cj) ? (cj[0] || {}) : (cj || {});
  return {
    token: String(c.whatsapp_access_token || '').trim(),
    phoneId: String(c.whatsapp_phone_id || '').trim(),
  };
}

function normalizeTo(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1') && /^[6-9]\d{9}$/.test(d.slice(1))) d = d.slice(1);
  if (d.length === 13 && d.startsWith('911') && /^[6-9]\d{9}$/.test(d.slice(3))) d = '91' + d.slice(3);
  if (d.length === 14 && d.startsWith('9191')) d = d.slice(2);
  if (d.length === 10 && /^[6-9]/.test(d)) d = '91' + d;
  while (d.startsWith('0') && d.length > 10) d = d.replace(/^0+/, '');
  return d;
}

let ext = {};
try { ext = $('Extract Phone Number').first().json || {}; } catch (e) { ext = {}; }
const bg = $('Brochure Gate').first().json || {};
const lead = $input.first().json || {};

let to = normalizeTo(ext.phone || ext.clean_phone || bg.phone || lead.phone || lead.phone_digits || '');
let link = String(bg.brochure_url_to_send || '').replace(/[\r\n\t]+/g, '').trim();
const project = bg.is_alternate_brochure ? (bg.alternate_project_name || '') : (bg.primary_project_name || '');

const { token, phoneId } = cfg();
if (!token || !phoneId || !to || !link) {
  return [{ json: { ...lead, brochure_wa_failed: true, fail_reason: 'missing_token_or_phone_or_link', has_token: !!token, has_phone_id: !!phoneId, has_to: !!to, has_link: !!link } }];
}

const text = [
  project ? ('Perfect! Sharing ' + project + ' brochure link:') : 'Perfect! Sharing brochure link:',
  link,
  'Aap chaho to main highlights bhi short mein bhej du.'
].join('\n');

try {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://graph.facebook.com/v18.0/' + phoneId + '/messages',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body: {
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: text },
    },
    json: true,
  });
  return [{ json: { ...lead, ...resp, brochure_link_sent: true, brochure_link: link } }];
} catch (e) {
  return [{ json: { ...lead, brochure_wa_failed: true, fail_reason: String(e && e.message || 'send_failed'), brochure_link: link } }];
}
"""

INSTAGRAM_WELCOME_JS = r"""function unwrap(raw) {
  return Array.isArray(raw) ? (raw[0] || {}) : (raw || {});
}

let client = {};
try { client = unwrap($('Clean Client Config').first().json); } catch (e) {}

const lead = $('Normalize Lead Data').first().json || {};
const recipient = String(lead.instagram_psid || lead.facebook_psid || '').trim();
let text = '';
try {
  const dl = $('Detect Language').first().json || {};
  text = String(dl.content && dl.content[0] && dl.content[0].text || '').trim();
} catch (e) {}
if (!text) text = 'Thanks for your interest. Our team will contact you shortly.';

const token = String(
  client.instagram_access_token ||
  client.facebook_access_token ||
  $env.META_PAGE_ACCESS_TOKEN ||
  ''
).replace(/[\r\n\t ]+/g, '').trim();

if (!recipient || !token) {
  return [{
    json: {
      ...lead,
      social_welcome_skipped: true,
      social_welcome_reason: !recipient ? 'missing_psid' : 'missing_meta_page_token',
    },
  }];
}

try {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://graph.facebook.com/v18.0/me/messages',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body: {
      recipient: { id: recipient },
      message: { text: text.substring(0, 1000) },
    },
    json: true,
  });
  return [{ json: { ...lead, ...resp, social_welcome_sent: true } }];
} catch (e) {
  return [{
    json: {
      ...lead,
      social_welcome_failed: true,
      social_welcome_reason: String(e && e.message || 'send_failed'),
    },
  }];
}
"""


def patch_lead_capture_hardening(w: dict[str, Any]) -> dict[str, Any]:
    _patch_if_phone(_node(w, "If"))
    _patch_dedup_code(_node(w, "Dedup Lead Capture"))
    for name in ("Normalize Phone", "Normalize Lead Data"):
        _patch_normalize_code(_node(w, name))
    for name in (
        "Notify Salesperson via WhatsApp",
        "Send Intro Video Link",
        "Send WhatsApp to Lead",
    ):
        _set_auth_header(_node(w, name))
    social = _node(w, "Send Instagram Welcome")
    social["type"] = "n8n-nodes-base.code"
    social["typeVersion"] = 2
    social["parameters"] = {"jsCode": INSTAGRAM_WELCOME_JS}
    social["onError"] = "continueRegularOutput"
    _node(w, "Send Brochure via WhatsApp").setdefault("parameters", {})["jsCode"] = BROCHURE_SEND_JS
    return w


def main() -> None:
    in_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/vaani-live-after-phone-dedup.json")
    out_path = Path(sys.argv[2]) if len(sys.argv) > 2 else in_path
    w = json.loads(in_path.read_text(encoding="utf-8"))
    patch_lead_capture_hardening(w)
    out_path.write_text(json.dumps(w, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
