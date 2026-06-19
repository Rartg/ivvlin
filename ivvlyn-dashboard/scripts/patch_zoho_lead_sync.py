#!/usr/bin/env python3
"""
Zoho sync — bothooks webhook only (ZOHO_INTERAKT_WEBHOOK_URL).

- CTWA / Interakt: forward unmodified body + Interakt-Signature (Parse Interakt path).
- Meta Lead Gen: Vaani / lead-capture only (no bothooks — Meta native CRM handles Zoho).
- Other lead-capture: build Interakt-shaped payload, sign, POST after Persist.
"""

from __future__ import annotations

import json
import uuid
from copy import deepcopy
from pathlib import Path

MARKER = "[ivvlyn] zoho webhook-only v9 raw-body"
META_VAANI_ONLY = "[ivvlyn] meta leadgen vaani-only no zoho"
ZOHO_DEFAULT_URL = "https://bothooks.legal251.in/lgapp/sarthakZohoCrmScript29000.php"
META_LEAD_CAPTURE_NODE = "Forward Meta Lead Capture"

_RESOLVE_JS = (Path(__file__).resolve().parent / "ctwa_project_resolve.js").read_text(encoding="utf-8")
_FORWARD_JS = (Path(__file__).resolve().parent / "zoho_webhook_forward.js").read_text(encoding="utf-8")

PREP_ZOHO_FORWARD_JS = rf"""// {MARKER} interakt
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

FORWARD_TO_ZOHO_JS = rf"""// {MARKER} interakt http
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
  const dup = out?.details?.data?.[0]?.code === 'DUPLICATE_DATA';
  const sigBad = out?.message === 'Invalid webhook signature';
  const created = out?.status === 'success' || String(out?.message || '').toLowerCase().includes('created');
  const ok = dup || (created && !sigBad);
  return [{{ json: {{ ...out, zoho_forward_ok: ok, zoho_url: url, ivvlyn_project: project, zoho_via: 'bothooks_interakt' }} }}];
}} catch (e) {{
  const msg = e?.response?.body || e?.message || String(e);
  return [{{ json: {{ zoho_forward_ok: false, error: msg, zoho_url: url, ivvlyn_project: project, zoho_via: 'bothooks_interakt' }} }}];
}}
"""

FORWARD_LEAD_TO_ZOHO_JS = rf"""// {MARKER} leadgen + lead-capture
{_FORWARD_JS}

const input = $input.first().json || {{}};
let lead = {{ ...input }};
try {{
  const norm = $('Normalize Lead Data').first().json || {{}};
  lead = {{ ...norm, ...lead }};
}} catch (e) {{}}

const src = String(lead.source || lead.primary_source || '').toLowerCase();
if (src === 'ctwa_whatsapp' || src === 'ctwa' || src === 'interakt_inbound') {{
  return [{{ json: {{ zoho_skipped: true, reason: 'ctwa_uses_interakt_forward', source: src }} }}];
}}
if (src === 'meta_lead_form') {{
  return [{{ json: {{ zoho_skipped: true, reason: 'meta_uses_leadgen_forward', source: src }} }}];
}}

if (!lead.phone && !lead.phone_number && !lead.sid) {{
  return [{{ json: {{ zoho_skipped: true, reason: 'no_phone', source: src }} }}];
}}

const row = $input.first().json || {{}};
const secret = String(row.zoho_signing_secret || '').trim();
const url = String(row.zoho_webhook_url || '{ZOHO_DEFAULT_URL}').trim();
if (!url.startsWith('http')) {{
  return [{{ json: {{ zoho_forward_ok: false, error: 'invalid_zoho_webhook_url', zoho_url: url, source: src }} }}];
}}
if (!url) return [{{ json: {{ zoho_forward_ok: false, error: 'missing_zoho_webhook_url' }} }}];

const built = buildInteraktBody(lead, {{ source: src }});
const bodyStr = JSON.stringify(built.bodyObj);
const sig = await signInteraktBody(bodyStr, secret);
if (!sig) {{
  const err = secret ? 'signing_failed' : 'missing_interakt_signing_secret';
  return [{{ json: {{ zoho_forward_ok: false, error: err, source: src }} }}];
}}

try {{
  const out = await this.helpers.httpRequest({{
    method: 'POST',
    url,
    headers: {{
      'Content-Type': 'application/json',
      'Interakt-Signature': sig,
      'X-Ivvlyn-Project': built.project,
      'X-Ivvlyn-Source': src || 'lead_capture',
    }},
    body: bodyStr,
    timeout: 20000,
  }});
  const ok = zohoResponseOk(out);
  return [{{ json: {{
    ...out,
    zoho_forward_ok: ok,
    zoho_url: url,
    ivvlyn_project: built.project,
    zoho_via: 'bothooks_lead_capture',
    source: src,
    phone: built.phone,
    name: built.name,
    zoho_hint: out?.message === 'Invalid webhook signature'
      ? 'Set INTERAKT_WEBHOOK_SECRET in n8n env (Interakt Developer Settings — not the API key)'
      : '',
  }} }}];
}} catch (e) {{
  const err = e?.response?.body || e?.message || String(e);
  return [{{ json: {{ zoho_forward_ok: false, error: err, zoho_url: url, source: src, zoho_via: 'bothooks_lead_capture' }} }}];
}}
"""

FORWARD_LEADGEN_TO_ZOHO_JS = rf"""// {MARKER} meta leadgen direct
{_FORWARD_JS}

const lead = $input.first().json || {{}};
const row = lead;
const src = String(lead.source || 'meta_lead_form').toLowerCase();
if (String(row.zoho_skip_meta || '').toLowerCase() === 'true') {{
  return [{{ json: {{ zoho_skipped: true, reason: 'meta_already_in_zoho_native', source: src }} }}];
}}
if (!lead.phone && !lead.phone_number) {{
  return [{{ json: {{ zoho_skipped: true, reason: 'meta_leadgen_no_phone' }} }}];
}}

const secret = String(row.zoho_signing_secret || '').trim();
const url = String(row.zoho_webhook_url || '{ZOHO_DEFAULT_URL}').trim();
if (!url.startsWith('http')) {{
  return [{{ json: {{ zoho_forward_ok: false, error: 'invalid_zoho_webhook_url', zoho_url: url, source: src }} }}];
}}
if (!url) return [{{ json: {{ zoho_forward_ok: false, error: 'missing_zoho_webhook_url' }} }}];

const built = buildInteraktBody(lead, {{ source: src, defaultProject: lead.project || lead.property_interest || '' }});
const bodyStr = JSON.stringify(built.bodyObj);
const sig = await signInteraktBody(bodyStr, secret);
if (!sig) {{
  const err = secret ? 'signing_failed' : 'missing_interakt_signing_secret';
  return [{{ json: {{ zoho_forward_ok: false, error: err, source: src }} }}];
}}

try {{
  const out = await this.helpers.httpRequest({{
    method: 'POST',
    url,
    headers: {{
      'Content-Type': 'application/json',
      'Interakt-Signature': sig,
      'X-Ivvlyn-Project': built.project,
      'X-Ivvlyn-Source': 'meta_lead_form',
    }},
    body: bodyStr,
    timeout: 20000,
  }});
  const ok = zohoResponseOk(out);
  return [{{ json: {{
    ...out,
    zoho_forward_ok: ok,
    zoho_url: url,
    ivvlyn_project: built.project,
    zoho_via: 'bothooks_meta_leadgen',
    source: src,
    phone: built.phone,
    name: built.name,
    meta_leadgen_id: lead.extra?.meta_leadgen_id || '',
    zoho_hint: out?.message === 'Invalid webhook signature'
      ? 'Set INTERAKT_WEBHOOK_SECRET in n8n env (Interakt Developer Settings — not the API key)'
      : '',
  }} }}];
}} catch (e) {{
  const err = e?.response?.body || e?.message || String(e);
  return [{{ json: {{ zoho_forward_ok: false, error: err, zoho_url: url, source: src, zoho_via: 'bothooks_meta_leadgen' }} }}];
}}
"""

NODE_FORWARD_LEADGEN = "Forward Meta Leadgen to Zoho"
NODE_FORWARD_CAPTURE = "Forward Lead Capture to Zoho"
NODE_SET_LEADGEN = "Attach Zoho Signing - Leadgen"
NODE_SET_CAPTURE = "Attach Zoho Signing - Capture"

ZOHO_SIGNING_SECRET_EXPR = (
    "={{ String($env.INTERAKT_WEBHOOK_SECRET || $env.INTERAKT_API_KEY || '').trim() }}"
)
ZOHO_WEBHOOK_URL_EXPR = (
    "={{ String($env.ZOHO_INTERAKT_WEBHOOK_URL || '"
    + ZOHO_DEFAULT_URL
    + "').trim() }}"
)

_CRM_DISCONNECT_FROM = {
    "Persist Lead - Supabase": {"Prep Zoho New Lead", "Forward Lead Capture to Zoho"},
    "Update Lead - Enhanced": {"Prep Zoho Payload"},
}


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def _set_js(w: dict, name: str, js: str) -> None:
    n = _node_by_name(w, name)
    if n:
        n["type"] = "n8n-nodes-base.code"
        n["typeVersion"] = 2
        n.setdefault("parameters", {})["jsCode"] = js
        n["onError"] = "continueRegularOutput"


def _ensure_signing_set_node(w: dict, name: str, position: list[int]) -> None:
    n = _node_by_name(w, name)
    params = {
        "mode": "manual",
        "duplicateItem": False,
        "assignments": {
            "assignments": [
                {
                    "id": str(uuid.uuid4()),
                    "name": "zoho_signing_secret",
                    "value": ZOHO_SIGNING_SECRET_EXPR,
                    "type": "string",
                },
                {
                    "id": str(uuid.uuid4()),
                    "name": "zoho_webhook_url",
                    "value": ZOHO_WEBHOOK_URL_EXPR,
                    "type": "string",
                },
            ]
        },
        "includeOtherFields": True,
        "options": {},
    }
    if n:
        n["parameters"] = params
        n["type"] = "n8n-nodes-base.set"
        n["typeVersion"] = 3.4
        n["position"] = position
        return
    w.setdefault("nodes", []).append(
        {
            "parameters": params,
            "id": str(uuid.uuid4()),
            "name": name,
            "type": "n8n-nodes-base.set",
            "typeVersion": 3.4,
            "position": position,
        }
    )


def _ensure_code_node(w: dict, name: str, js: str, position: list[int]) -> None:
    n = _node_by_name(w, name)
    if n:
        _set_js(w, name, js)
        n["position"] = position
        return
    w.setdefault("nodes", []).append({
        "parameters": {"jsCode": js},
        "id": str(uuid.uuid4()),
        "name": name,
        "type": "n8n-nodes-base.code",
        "typeVersion": 2,
        "position": position,
        "onError": "continueRegularOutput",
    })


def _disconnect_crm_paths(w: dict) -> None:
    con = w.get("connections", {})
    for src, drop in _CRM_DISCONNECT_FROM.items():
        if src not in con:
            continue
        for row in con[src].get("main", []):
            row[:] = [e for e in row if isinstance(e, dict) and e.get("node") not in drop]


def _wire_src_to_set_to_dst(w: dict, src: str, set_name: str, dst: str) -> None:
    con = w.setdefault("connections", {})
    row = con.setdefault(src, {}).setdefault("main", [[]])[0]
    row[:] = [e for e in row if isinstance(e, dict) and e.get("node") not in {dst, set_name}]
    if set_name not in {e.get("node") for e in row}:
        row.append({"node": set_name, "type": "main", "index": 0})
    con[set_name] = {"main": [[{"node": dst, "type": "main", "index": 0}]]}


def _disconnect_meta_leadgen_zoho(w: dict) -> None:
    """Meta leadgen → Vaani only; do not wire Process Meta Leadgen to bothooks."""
    process = _node_by_name(w, "Process Meta Leadgen")
    if not process:
        return
    con = w.setdefault("connections", {})
    drop = {NODE_SET_LEADGEN, NODE_FORWARD_LEADGEN}
    row = con.setdefault("Process Meta Leadgen", {}).setdefault("main", [[]])[0]
    row[:] = [e for e in row if isinstance(e, dict) and e.get("node") not in drop]
    targets = {e.get("node") for e in row}
    if META_LEAD_CAPTURE_NODE not in targets:
        row.append({"node": META_LEAD_CAPTURE_NODE, "type": "main", "index": 0})
    for orphan in drop:
        if orphan in con and _node_by_name(w, orphan):
            pass  # nodes may remain unused; connections cleared from Process


def _wire_unified_zoho(w: dict) -> None:
    """Non-meta lead-capture → bothooks. Meta leadgen stays Vaani-only."""
    persist = _node_by_name(w, "Persist Lead - Supabase")
    pos_s = persist.get("position") if persist else [0, 6000]

    _ensure_signing_set_node(w, NODE_SET_CAPTURE, [pos_s[0] + 100, pos_s[1] + 120])
    _ensure_code_node(w, NODE_FORWARD_CAPTURE, FORWARD_LEAD_TO_ZOHO_JS, [pos_s[0] + 320, pos_s[1] + 120])

    if persist:
        _wire_src_to_set_to_dst(w, "Persist Lead - Supabase", NODE_SET_CAPTURE, NODE_FORWARD_CAPTURE)

    _disconnect_meta_leadgen_zoho(w)


def patch_zoho_lead_sync(w: dict) -> dict:
    w = deepcopy(w)
    _set_js(w, "Prep Zoho Forward", PREP_ZOHO_FORWARD_JS)
    _set_js(w, "Forward to Zoho", FORWARD_TO_ZOHO_JS)
    _disconnect_crm_paths(w)
    _wire_unified_zoho(w)
    return w


def main() -> None:
    import sys

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    w = patch_zoho_lead_sync(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
