#!/usr/bin/env python3
"""
Zoho sync — bothooks webhook only (ZOHO_INTERAKT_WEBHOOK_URL).

- CTWA / Interakt: enrich body with resolved project + re-sign for Zoho (Parse Interakt path).
- Meta Lead Gen: Vaani / lead-capture only (no bothooks — Meta native CRM handles Zoho).
- Other lead-capture: build Interakt-shaped payload, sign, POST after Persist.
"""

from __future__ import annotations

import json
import uuid
from copy import deepcopy
from pathlib import Path

MARKER = "[ivvlyn] zoho webhook-only v13 raw-forward-fallback"
META_VAANI_ONLY = "[ivvlyn] meta leadgen vaani-only no zoho"
ZOHO_DEFAULT_URL = "https://bothooks.legal251.in/lgapp/sarthakZohoCrmScript29000.php"
META_LEAD_CAPTURE_NODE = "Forward Meta Lead Capture"

_RESOLVE_JS = (Path(__file__).resolve().parent / "ctwa_project_resolve.js").read_text(encoding="utf-8")
_FORWARD_JS = (Path(__file__).resolve().parent / "zoho_webhook_forward.js").read_text(encoding="utf-8")

PREP_ZOHO_FORWARD_JS = rf"""// {MARKER} interakt
{_RESOLVE_JS}
{_FORWARD_JS}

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

const originalBody = bodyIsString && typeof zohoBody === 'string' ? zohoBody : JSON.stringify(zohoBody || {{}});
const signingSecret = resolveInteraktSigningSecret('');
let zohoBodyEnriched = false;
let enrichedBody = '';
if (project && signingSecret) {{
  const enriched = enrichInteraktBodyForZoho(originalBody, project);
  if (enriched.enriched) {{
    enrichedBody = enriched.bodyStr;
    zohoBodyEnriched = true;
  }}
}}

return [{{ json: {{
  zoho_url: url,
  zoho_body: originalBody,
  zoho_body_is_string: true,
  interakt_signature: sig,
  zoho_original_body: originalBody,
  zoho_original_signature: sig,
  zoho_enriched_body: enrichedBody,
  zoho_body_enriched: zohoBodyEnriched,
  zoho_can_resign: !!signingSecret,
  ivvlyn_project: project || '',
}} }}];
"""

FORWARD_TO_ZOHO_JS = rf"""// {MARKER} interakt http
{_FORWARD_JS}

async function postBothooks(url, bodyStr, sig, project, meta) {{
  const headers = {{
    'Content-Type': 'application/json',
    'Interakt-Signature': sig,
  }};
  if (project) {{
    headers['X-Ivvlyn-Project'] = project;
    headers['X-Ivvlyn-Property-Interest'] = project;
    headers['X-Ivvlyn-Primary-Project-Name'] = project;
  }}
  const out = await this.helpers.httpRequest({{
    method: 'POST',
    url,
    headers,
    timeout: 15000,
    body: bodyStr,
  }});
  const sigBad = out?.message === 'Invalid webhook signature';
  const ok = zohoResponseOk(out) && !sigBad;
  return {{ out, ok, sigBad }};
}}

const prep = $input.first().json || {{}};
const url = String(prep.zoho_url || '').trim();
const project = String(prep.ivvlyn_project || '').trim();
const originalBody = String(prep.zoho_original_body || prep.zoho_body || '').trim();
const originalSig = String(prep.zoho_original_signature || prep.interakt_signature || '').trim();
const enrichedBody = String(prep.zoho_enriched_body || '').trim();

if (!url) {{
  return [{{ json: {{ zoho_forward_ok: false, error: 'zoho_forward_missing_url' }} }}];
}}
if (!originalBody || !originalSig) {{
  return [{{ json: {{ zoho_forward_ok: false, error: 'missing_interakt_signature', skipped: true }} }}];
}}

let mode = 'bothooks_interakt_raw';
let bodyStr = originalBody;
let sig = originalSig;
let triedEnriched = false;

if (prep.zoho_body_enriched && enrichedBody && prep.zoho_can_resign) {{
  const secret = resolveInteraktSigningSecret('');
  const newSig = secret ? await signInteraktBody(enrichedBody, secret) : '';
  if (newSig) {{
    triedEnriched = true;
    try {{
      const first = await postBothooks.call(this, url, enrichedBody, newSig, project, {{ enriched: true }});
      if (first.ok) {{
        return [{{ json: {{
          ...first.out,
          zoho_forward_ok: true,
          zoho_url: url,
          ivvlyn_project: project,
          zoho_via: 'bothooks_interakt_enriched',
          zoho_body_enriched: true,
        }} }}];
      }}
    }} catch (e) {{
      /* fall through to raw forward */
    }}
  }}
}}

try {{
  const raw = await postBothooks.call(this, url, bodyStr, sig, project, {{ enriched: false, triedEnriched }});
  const hint = triedEnriched && raw.sigBad
    ? 'Enriched Zoho body rejected — forwarded raw Interakt payload. Set INTERAKT_WEBHOOK_SECRET (Interakt Developer Settings webhook secret, not API key) for project traits injection.'
    : (raw.sigBad ? 'Invalid webhook signature on raw Interakt payload' : '');
  return [{{ json: {{
    ...raw.out,
    zoho_forward_ok: raw.ok,
    zoho_url: url,
    ivvlyn_project: project,
    zoho_via: mode,
    zoho_body_enriched: false,
    zoho_forward_degraded: triedEnriched && raw.ok,
    zoho_hint: hint,
  }} }}];
}} catch (e) {{
  const msg = e?.response?.body || e?.message || String(e);
  return [{{ json: {{
    zoho_forward_ok: false,
    error: msg,
    zoho_url: url,
    ivvlyn_project: project,
    zoho_via: mode,
    zoho_body_enriched: false,
    zoho_hint: triedEnriched
      ? 'Set INTERAKT_WEBHOOK_SECRET in n8n (Interakt Developer Settings — not the API key)'
      : '',
  }} }}];
}}
"""

FORWARD_LEAD_TO_ZOHO_JS = rf"""// {MARKER} leadgen + lead-capture
{_RESOLVE_JS}
{_FORWARD_JS}

const input = $input.first().json || {{}};
let lead = {{ ...input }};
try {{
  const norm = $('Normalize Lead Data').first().json || {{}};
  lead = {{ ...norm, ...lead }};
}} catch (e) {{}}

const src = String(lead.source || lead.primary_source || '').toLowerCase();
const isCtwa =
  src === 'ctwa_whatsapp' ||
  src === 'ctwa' ||
  lead.ctwa_matched === true ||
  String(lead.ctwa_matched || '').toLowerCase() === 'true';

if (src === 'interakt_inbound' && !isCtwa) {{
  return [{{ json: {{ zoho_skipped: true, reason: 'organic_interakt_uses_parse_forward', source: src }} }}];
}}
if (src === 'meta_lead_form') {{
  return [{{ json: {{ zoho_skipped: true, reason: 'meta_uses_leadgen_forward', source: src }} }}];
}}

if (!lead.phone && !lead.phone_number && !lead.sid) {{
  return [{{ json: {{ zoho_skipped: true, reason: 'no_phone', source: src }} }}];
}}

if (isCtwa) {{
  const resolved = resolveCtwaProjectDisplay({{
    message: lead.message || lead.message_body || lead.text || '',
    text: lead.message || lead.message_body || lead.text || '',
    ad_project: lead.ad_project || '',
    primary_project_name: lead.primary_project_name || '',
    property_interest: lead.property_interest || '',
  }});
  if (resolved) {{
    lead.ad_project = resolved;
    lead.primary_project_name = resolved;
    lead.property_interest = resolved;
  }}
}}

const row = $input.first().json || {{}};
const secret = resolveInteraktSigningSecret(row.zoho_signing_secret || '');
const url = String(row.zoho_webhook_url || '{ZOHO_DEFAULT_URL}').trim();
if (!url.startsWith('http')) {{
  return [{{ json: {{ zoho_forward_ok: false, error: 'invalid_zoho_webhook_url', zoho_url: url, source: src }} }}];
}}
if (!url) return [{{ json: {{ zoho_forward_ok: false, error: 'missing_zoho_webhook_url' }} }}];

const built = buildInteraktBody(lead, {{ source: isCtwa ? 'ctwa_whatsapp' : src, defaultProject: lead.primary_project_name || '' }});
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
      'X-Ivvlyn-Source': isCtwa ? 'ctwa_whatsapp' : (src || 'lead_capture'),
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
    zoho_via: isCtwa ? 'bothooks_ctwa_persist_fallback' : 'bothooks_lead_capture',
    source: src,
    phone: built.phone,
    name: built.name,
    zoho_hint: out?.message === 'Invalid webhook signature'
      ? 'Set INTERAKT_WEBHOOK_SECRET in n8n env (Interakt Developer Settings — not the API key)'
      : '',
  }} }}];
}} catch (e) {{
  const err = e?.response?.body || e?.message || String(e);
  return [{{ json: {{ zoho_forward_ok: false, error: err, zoho_url: url, source: src, zoho_via: isCtwa ? 'bothooks_ctwa_persist_fallback' : 'bothooks_lead_capture' }} }}];
}}
"""

ZOHO_MANUAL_BACKFILL_JS = rf"""// {MARKER}
{_RESOLVE_JS}
{_FORWARD_JS}

const inp = $input.first().json?.body || $input.first().json || {{}};
const leadId = String(inp.lead_id || '').trim();
const name = String(inp.name || 'WhatsApp Lead').trim();
const phoneRaw = String(inp.phone || '').replace(/\\D/g, '');
const message = String(inp.message || '').trim();
let project = String(inp.project || inp.primary_project_name || inp.property_interest || '').trim();

if (!project) {{
  project = resolveCtwaProjectDisplay({{
    message,
    text: message,
    ad_project: inp.ad_project || '',
    primary_project_name: inp.primary_project_name || '',
    property_interest: inp.property_interest || '',
  }});
}}
if (!project) project = 'Singapore Miracle';

const url = String($env.ZOHO_INTERAKT_WEBHOOK_URL || '{ZOHO_DEFAULT_URL}').trim();
const secret = resolveInteraktSigningSecret('');
if (!url) return [{{ json: {{ ok: false, error: 'missing_zoho_webhook_url', lead_id: leadId }} }}];
if (!secret) return [{{ json: {{ ok: false, error: 'missing_interakt_webhook_secret_not_api_key', lead_id: leadId, zoho_hint: 'Set INTERAKT_WEBHOOK_SECRET in n8n (Interakt Developer Settings webhook secret)' }} }}];

const lead = {{
  name,
  phone: phoneRaw,
  message: message || ('Interested in ' + project),
  ad_project: project,
  primary_project_name: project,
  property_interest: project,
  source: 'ctwa_whatsapp',
  lead_id: leadId,
}};
const built = buildInteraktBody(lead, {{ source: 'ctwa_whatsapp', defaultProject: project }});
const bodyStr = JSON.stringify(built.bodyObj);
const sig = await signInteraktBody(bodyStr, secret);
if (!sig) return [{{ json: {{ ok: false, error: 'signing_failed', lead_id: leadId, project }} }}];

try {{
  const out = await this.helpers.httpRequest({{
    method: 'POST',
    url,
    headers: {{
      'Content-Type': 'application/json',
      'Interakt-Signature': sig,
      'X-Ivvlyn-Project': built.project || project,
      'X-Ivvlyn-Source': 'ctwa_whatsapp',
    }},
    body: bodyStr,
    timeout: 20000,
  }});
  const ok = zohoResponseOk(out);
  return [{{ json: {{
    ok,
    lead_id: leadId,
    name,
    phone: phoneRaw,
    project: built.project || project,
    zoho_response: out,
    zoho_via: 'bothooks_manual_self_sign',
  }} }}];
}} catch (e) {{
  const err = e?.response?.body || e?.message || String(e);
  return [{{ json: {{ ok: false, lead_id: leadId, name, phone: phoneRaw, project, error: err }} }}];
}}
"""

PREP_ZOHO_CRM_BACKFILL_JS = rf"""// {MARKER} crm backfill from supabase
{_RESOLVE_JS}
const body = $input.first().json?.body || $input.first().json || {{}};
const leadId = String(body.lead_id || '').trim();
if (!leadId) throw new Error('backfill_missing_lead_id');

const projectOverride = String(body.project || body.primary_project_name || '').trim();
const base = String($env.SUPABASE_URL || '').replace(/\\/$/, '');
const key = $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY || '';
const rows = await this.helpers.httpRequest({{
  method: 'GET',
  url: base + '/rest/v1/leads?lead_id=eq.' + encodeURIComponent(leadId) + '&select=*',
  headers: {{ apikey: key, Authorization: 'Bearer ' + key }},
  json: true,
}});
const lead = Array.isArray(rows) ? rows[0] : null;
if (!lead) throw new Error('backfill_lead_not_found:' + leadId);

const name = String(lead.name || 'Unknown').trim();
const phone = String(lead.phone || '').trim();
let project = projectOverride || String(lead.primary_project_name || lead.property_interest || '').trim();
if (!project || /marina/i.test(project)) {{
  const msg = String(lead.message || lead.message_body || '').trim();
  if (msg && /riyasat|maharaja|oracle|miracle|marina|virasat|luxuria|one street/i.test(msg)) {{
    project = resolveCtwaProjectDisplay({{
      message: msg,
      text: msg,
      ad_project: lead.ad_project || '',
      primary_project_name: lead.primary_project_name || '',
      property_interest: lead.property_interest || '',
    }}) || project;
  }}
}}
const parts = name.split(/\\s+/).filter(Boolean);
const lastName = parts.length > 1 ? parts[parts.length - 1] : name;
const firstName = parts.length > 1 ? parts.slice(0, -1).join(' ') : '';

const zohoPayload = {{
  data: [{{
    Last_Name: lastName || 'Unknown',
    First_Name: firstName,
    Phone: phone,
    Lead_Source: lead.primary_source || lead.source || 'WhatsApp CTWA',
    Description: 'Vaani SSP Backfill | Project: ' + (project || 'Unknown') + ' | ' + leadId,
    Project_Interest: project,
    Vaani_Stage: lead.stage || 'new',
    Vaani_Score: lead.score || 25,
  }}],
}};

return [{{ json: {{ zoho_payload: JSON.stringify(zohoPayload), lead_id: leadId, phone, primary_project_name: project }} }}];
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
    "={{ String($env.INTERAKT_WEBHOOK_SECRET || $env.ZOHO_BOTHOOKS_SIGNING_SECRET || '').trim() }}"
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
    _set_js(w, "Zoho Manual Backfill", ZOHO_MANUAL_BACKFILL_JS)
    _set_js(w, "Prep Zoho Backfill", PREP_ZOHO_CRM_BACKFILL_JS)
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
