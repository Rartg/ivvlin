#!/usr/bin/env python3
"""
Zoho sync — direct CRM API (v17). Replaces bothooks for Vaani outbound.

Paths:
  - New lead: Persist → Prep Zoho New Lead → CRM upsert → Patch zoho_lead_id → sync_logs
  - Reply update: Update Lead → Prep Zoho Payload → same chain
  - Interakt inbound: Parse Interakt → Prep Zoho Interakt CRM → same chain
  - Site visit: Create Site Visit Record → Prep Zoho Site Visit → same chain
  - Backfill webhooks → Prep Zoho Backfill → same chain
"""

from __future__ import annotations

import json
import uuid
from copy import deepcopy
from pathlib import Path

MARKER = "[ivvlyn] zoho direct crm v18 standard-fields"
META_VAANI_ONLY = "[ivvlyn] meta leadgen vaani-only no zoho"

_RESOLVE_JS = (Path(__file__).resolve().parent / "ctwa_project_resolve.js").read_text(encoding="utf-8")
_CRM_DIRECT_JS = (Path(__file__).resolve().parent / "zoho_crm_direct.js").read_text(encoding="utf-8")
_SHARED = _RESOLVE_JS + "\n" + _CRM_DIRECT_JS

NODE_UPSERT = "Zoho CRM - Upsert Lead"
NODE_PATCH_ID = "Patch Lead Zoho ID"
NODE_SYNC_LOG = "Prep Zoho Sync Log"
NODE_LOG_RESULT = "Log Zoho Sync Result"
NODE_PREP_NEW = "Prep Zoho New Lead"
NODE_PREP_PAYLOAD = "Prep Zoho Payload"
NODE_PREP_INTERAKT = "Prep Zoho Interakt CRM"
NODE_PREP_BACKFILL = "Prep Zoho Backfill"
NODE_PREP_SITE_VISIT = "Prep Zoho Site Visit"
NODE_SET_CAPTURE = "Attach Zoho Signing - Capture"
NODE_FORWARD_CAPTURE = "Forward Lead Capture to Zoho"
NODE_PREP_FORWARD = "Prep Zoho Forward"
NODE_FORWARD = "Forward to Zoho"
NODE_MANUAL_BACKFILL = "Zoho Manual Backfill"

PREP_ZOHO_NEW_LEAD_JS = f"""// {MARKER} new lead
{_SHARED}

function firstJson(name) {{
  try {{ return $(name).first().json || {{}}; }} catch (e) {{ return {{}}; }}
}}

const persisted = firstJson('Persist Lead - Supabase');
const norm = firstJson('Normalize Lead Data');
const bm = firstJson('Budget Matcher');
const ctwa = firstJson('Detect CTWA Source');
const lead = {{ ...norm, ...ctwa, ...bm, ...persisted }};

if (isZohoBrokerLead(lead)) {{
  return [{{ json: {{ skip_zoho_crm: true, reason: 'broker_form_lead', lead }} }}];
}}

if (!lead.phone && !lead.sid) {{
  return [{{ json: {{ skip_zoho_crm: true, reason: 'no_phone' }} }}];
}}

const project = resolveProjectForZoho(lead);
const payload = buildZohoUpsertPayload(lead, {{ stage: 'new', status: 'cold' }});

return [{{ json: {{
  zoho_payload: JSON.stringify(payload),
  lead_id: String(lead.lead_id || lead.id || '').trim(),
  phone: normalizeZohoPhone(lead.phone || lead.sid),
  primary_project_name: project,
  zoho_via: 'new_lead',
  lead,
}} }}];
"""

PREP_ZOHO_PAYLOAD_JS = f"""// {MARKER} stage update
{_SHARED}

function firstJson(name) {{
  try {{ return $(name).first().json || {{}}; }} catch (e) {{ return {{}}; }}
}}

const st = firstJson('Stage Calculator');
const rb = firstJson('Rule-Based Scoring Engine');
const bm = firstJson('Budget Matcher');
const ext = firstJson('Extract Phone Number');
const lead = {{ ...ext, ...rb, ...bm, ...st }};

if (isZohoBrokerLead(lead)) {{
  return [{{ json: {{ skip_zoho_crm: true, reason: 'broker_form_lead', lead }} }}];
}}

const phone = normalizeZohoPhone(lead.phone || lead.sid);
if (!phone) {{
  return [{{ json: {{ skip_zoho_crm: true, reason: 'no_phone' }} }}];
}}

const project = resolveProjectForZoho(lead);
const stage = String(st.next_stage || lead.next_stage || lead.stage || 'new');
const status = String(st.new_status || lead.new_status || lead.status || 'cold');
const payload = buildZohoUpsertPayload(lead, {{ stage, status, project }});

return [{{ json: {{
  zoho_payload: JSON.stringify(payload),
  lead_id: String(lead.lead_id || lead.id || rb.lead_id || '').trim(),
  phone,
  primary_project_name: project,
  zoho_via: 'stage_update',
  lead,
}} }}];
"""

PREP_ZOHO_INTERAKT_JS = f"""// {MARKER} interakt inbound
{_SHARED}

const parsed = $('Parse Interakt Inbound').first().json || {{}};
if (parsed.skip || parsed.ack_only) {{
  return [{{ json: {{ skip_zoho_crm: true, reason: parsed.ack_only ? 'ack_only' : 'skipped' }} }}];
}}

const phone = normalizeZohoPhone(parsed.phone || parsed.sid || '');
if (!phone) {{
  return [{{ json: {{ skip_zoho_crm: true, reason: 'no_phone' }} }}];
}}

const isCtwa =
  parsed.source === 'ctwa_whatsapp' ||
  parsed.ctwa_detected === true ||
  parsed.is_ctwa === true ||
  parsed.ctwa_matched === true;

const lead = {{
  name: String(parsed.profile_name || parsed.name || 'WhatsApp Lead').trim(),
  phone,
  message: String(parsed.text || parsed.message || '').trim(),
  text: String(parsed.text || parsed.message || '').trim(),
  ad_project: String(parsed.ad_project || '').trim(),
  primary_project_name: String(parsed.ad_project || '').trim(),
  property_interest: String(parsed.ad_project || '').trim(),
  source: isCtwa ? 'ctwa_whatsapp' : (parsed.source || 'interakt_inbound'),
  lead_id: String(parsed.lead_id || '').trim(),
}};

if (isZohoBrokerLead(lead)) {{
  return [{{ json: {{ skip_zoho_crm: true, reason: 'broker_form_lead', lead }} }}];
}}

const project = resolveProjectForZoho(lead);
const payload = buildZohoUpsertPayload(lead, {{ stage: 'new', status: 'cold', project }});

return [{{ json: {{
  zoho_payload: JSON.stringify(payload),
  lead_id: lead.lead_id,
  phone,
  primary_project_name: project,
  zoho_via: isCtwa ? 'interakt_ctwa' : 'interakt_inbound',
  lead,
}} }}];
"""

PREP_ZOHO_BACKFILL_JS = f"""// {MARKER} backfill
{_SHARED}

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

if (projectOverride) {{
  lead.primary_project_name = projectOverride;
  lead.property_interest = projectOverride;
}}

if (isZohoBrokerLead(lead)) {{
  return [{{ json: {{ skip_zoho_crm: true, reason: 'broker_form_lead', lead_id: leadId, lead }} }}];
}}

const project = resolveProjectForZoho(lead);
const payload = buildZohoUpsertPayload(lead, {{
  stage: lead.stage || 'new',
  status: lead.status || 'cold',
  project,
  description: 'Vaani SSP Backfill | Project: ' + (project || 'Unknown') + ' | ' + leadId,
}});

return [{{ json: {{
  zoho_payload: JSON.stringify(payload),
  lead_id: leadId,
  phone: normalizeZohoPhone(lead.phone),
  primary_project_name: project,
  zoho_via: 'backfill',
  lead,
}} }}];
"""

PREP_ZOHO_SITE_VISIT_JS = f"""// {MARKER} site visit
{_SHARED}

const visit = $input.first().json || {{}};
let st = {{}};
let rb = {{}};
try {{ st = $('Stage Calculator').first().json || {{}}; }} catch (e) {{}}
try {{ rb = $('Rule-Based Scoring Engine').first().json || {{}}; }} catch (e) {{}}

const lead = {{
  ...rb,
  ...st,
  lead_id: String(visit.lead_id || st.lead_id || rb.lead_id || '').trim(),
  phone: visit.phone || st.phone || rb.phone,
  name: st.name || rb.name || visit.name,
  message: st.message_body || st.message || rb.message || '',
}};

if (isZohoBrokerLead(lead)) {{
  return [{{ json: {{ skip_zoho_crm: true, reason: 'broker_form_lead', lead }} }}];
}}

const phone = normalizeZohoPhone(lead.phone);
if (!phone) {{
  return [{{ json: {{ skip_zoho_crm: true, reason: 'no_phone' }} }}];
}}

const scheduled = String(visit.scheduled_at || '').trim();
let note = 'Site visit booked';
if (scheduled) {{
  try {{
    note += ': ' + new Date(scheduled).toLocaleString('en-IN', {{ timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }});
  }} catch (e) {{
    note += ': ' + scheduled;
  }}
}}
if (visit.maps_link) note += ' | Map: ' + visit.maps_link;

const project = resolveProjectForZoho(lead);
const payload = buildZohoUpsertPayload(lead, {{
  stage: 'site_visit_booked',
  status: st.new_status || rb.new_status || 'warm',
  project,
  site_visit_at: scheduled,
  site_visit_note: note,
  description: note,
}});

return [{{ json: {{
  zoho_payload: JSON.stringify(payload),
  lead_id: lead.lead_id,
  phone,
  primary_project_name: project,
  zoho_via: 'site_visit',
  lead,
}} }}];
"""

ZOHO_CRM_UPSERT_JS = f"""// {MARKER} upsert
{_SHARED}

const prep = $input.first().json || {{}};
if (prep.skip_zoho_crm || prep.skip_zoho_new_lead) {{
  return [{{ json: {{ ...prep, zoho_crm_ok: false, skipped: true }} }}];
}}
if (isZohoBrokerLead(prep.lead || prep)) {{
  return [{{ json: {{ ...prep, skip_zoho_crm: true, reason: 'broker_form_lead', zoho_crm_ok: false, skipped: true }} }}];
}}

let payload = prep.zoho_payload;
if (typeof payload === 'string' && payload.trim()) {{
  try {{ payload = JSON.parse(payload); }} catch (e) {{ payload = null; }}
}}
if (!payload || !Array.isArray(payload.data)) {{
  payload = prep.zoho_crm_payload || {{ data: [] }};
}}
if (!payload.duplicate_check_fields) payload.duplicate_check_fields = ['Phone'];

const tokenOut = await zohoAccessToken.call(this);
const token = String((tokenOut && tokenOut.token) || tokenOut || '').trim();
if (!token) {{
  return [{{ json: {{
    zoho_crm_ok: false,
    error: (tokenOut && tokenOut.error) || 'no_zoho_token',
    zoho_env: (tokenOut && tokenOut.env) || {{}},
    lead_id: prep.lead_id || '',
  }} }}];
}}

try {{
  const out = await this.helpers.httpRequest({{
    method: 'POST',
    url: zohoCrmApiBase() + '/Leads/upsert',
    headers: {{
      Authorization: 'Zoho-oauthtoken ' + token,
      'Content-Type': 'application/json',
    }},
    body: payload,
    json: true,
    timeout: 20000,
  }});
  const ok = zohoUpsertOk(out);
  const zohoId = zohoLeadIdFromResponse(out);
  return [{{ json: {{
    ...out,
    zoho_crm_ok: ok,
    zoho_lead_id: zohoId,
    lead_id: prep.lead_id || '',
    primary_project_name: prep.primary_project_name || '',
    zoho_via: prep.zoho_via || 'direct_crm',
    phone: prep.phone || '',
  }} }}];
}} catch (e) {{
  const err = e?.response?.body || e?.message || String(e);
  return [{{ json: {{
    zoho_crm_ok: false,
    error: 'zoho_upsert: ' + (typeof err === 'object' ? JSON.stringify(err) : err),
    lead_id: prep.lead_id || '',
    zoho_via: prep.zoho_via || 'direct_crm',
  }} }}];
}}
"""

PATCH_LEAD_ZOHO_ID_JS = f"""// {MARKER} patch supabase zoho_lead_id
const upsert = $input.first().json || {{}};
const zohoId = String(upsert.zoho_lead_id || '').trim();
let leadId = String(upsert.lead_id || '').trim();

if (!leadId) {{
  for (const name of ['Prep Zoho Payload', 'Prep Zoho New Lead', 'Prep Zoho Interakt CRM', 'Prep Zoho Site Visit', 'Prep Zoho Backfill']) {{
    try {{
      const j = $(name).first().json || {{}};
      const lid = String(j.lead_id || j.lead?.lead_id || '').trim();
      if (lid) {{ leadId = lid; break; }}
    }} catch (e) {{}}
  }}
}}

if (!zohoId || !leadId || upsert.zoho_crm_ok !== true) {{
  return [{{ json: {{ ...upsert, zoho_id_patch_skipped: true, lead_id: leadId, zoho_lead_id: zohoId }} }}];
}}

const base = String($env.SUPABASE_URL || '').replace(/\\/$/, '');
const key = $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY || '';
try {{
  await this.helpers.httpRequest({{
    method: 'PATCH',
    url: base + '/rest/v1/leads?lead_id=eq.' + encodeURIComponent(leadId),
    headers: {{
      apikey: key,
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    }},
    body: {{ zoho_lead_id: zohoId }},
    json: true,
    timeout: 15000,
  }});
  return [{{ json: {{ ...upsert, zoho_lead_id: zohoId, lead_id: leadId, zoho_id_patched: true }} }}];
}} catch (e) {{
  const err = e?.response?.body || e?.message || String(e);
  return [{{ json: {{ ...upsert, zoho_id_patch_error: err, lead_id: leadId, zoho_lead_id: zohoId }} }}];
}}
"""

PREP_ZOHO_SYNC_LOG_JS = f"""// {MARKER} sync log
const zohoResp = $input.first().json || {{}};
let lead = {{}};
for (const name of ['Prep Zoho Payload', 'Prep Zoho New Lead', 'Prep Zoho Interakt CRM', 'Prep Zoho Site Visit', 'Prep Zoho Backfill']) {{
  try {{
    const j = $(name).first().json || {{}};
    if (j.lead_id || j.lead?.lead_id) {{
      lead = j.lead || j;
      break;
    }}
  }} catch (e) {{}}
}}

const success = zohoResp.zoho_crm_ok === true;
const zohoVia = zohoResp.zoho_via || 'direct_crm';
return [{{ json: {{
  lead_id: String(lead.lead_id || lead.id || zohoResp.lead_id || '').trim(),
  integration: 'zoho',
  action_type: 'upsert',
  event_type: 'upsert_lead',
  status: success ? 'success' : 'failed',
  error_message: success ? '' : JSON.stringify(zohoResp.error || zohoResp),
  attempted_at: new Date().toISOString(),
  zoho_lead_id: String(zohoResp.zoho_lead_id || '').trim(),
  payload: JSON.stringify({{ zoho_via: zohoVia }}),
}} }}];
"""

_BOTHOOKS_DROP_FROM = {
    "Persist Lead - Supabase": {NODE_SET_CAPTURE, NODE_FORWARD_CAPTURE},
    "Parse Interakt Inbound": {NODE_PREP_FORWARD, NODE_FORWARD},
    "Webhook - Zoho Lead Backfill": {NODE_MANUAL_BACKFILL},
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


def _ensure_code_node(w: dict, name: str, js: str, position: list[int]) -> None:
    n = _node_by_name(w, name)
    if n:
        _set_js(w, name, js)
        n["position"] = position
        return
    w.setdefault("nodes", []).append(
        {
            "parameters": {"jsCode": js},
            "id": str(uuid.uuid4()),
            "name": name,
            "type": "n8n-nodes-base.code",
            "typeVersion": 2,
            "position": position,
            "onError": "continueRegularOutput",
        }
    )


def _remove_targets(con: dict, src: str, drop: set[str]) -> None:
    if src not in con or not drop:
        return
    for row in con[src].get("main", []):
        row[:] = [e for e in row if isinstance(e, dict) and e.get("node") not in drop]


def _append_parallel(con: dict, src: str, dst: str) -> None:
    row = con.setdefault(src, {}).setdefault("main", [[]])[0]
    targets = {e.get("node") for e in row if isinstance(e, dict)}
    if dst not in targets:
        row.append({"node": dst, "type": "main", "index": 0})


def _wire_chain(con: dict, nodes: list[str]) -> None:
    for a, b in zip(nodes, nodes[1:]):
        con[a] = {"main": [[{"node": b, "type": "main", "index": 0}]]}


def _disconnect_bothooks(w: dict) -> None:
    con = w.setdefault("connections", {})
    for src, drop in _BOTHOOKS_DROP_FROM.items():
        _remove_targets(con, src, drop)


def _wire_crm_upsert_chain(w: dict) -> None:
    con = w.setdefault("connections", {})
    _wire_chain(con, [NODE_UPSERT, NODE_PATCH_ID, NODE_SYNC_LOG, NODE_LOG_RESULT])

    for prep in (NODE_PREP_NEW, NODE_PREP_PAYLOAD, NODE_PREP_INTERAKT, NODE_PREP_BACKFILL, NODE_PREP_SITE_VISIT):
        if _node_by_name(w, prep):
            con[prep] = {"main": [[{"node": NODE_UPSERT, "type": "main", "index": 0}]]}


def _wire_direct_crm_paths(w: dict) -> None:
    con = w.setdefault("connections", {})
    persist = _node_by_name(w, "Persist Lead - Supabase")
    pos = persist.get("position") if persist else [0, 6000]

    _ensure_code_node(w, NODE_PREP_NEW, PREP_ZOHO_NEW_LEAD_JS, [pos[0] + 200, pos[1] + 80])
    _ensure_code_node(w, NODE_PREP_INTERAKT, PREP_ZOHO_INTERAKT_JS, [pos[0] - 400, pos[1] - 200])
    _ensure_code_node(w, NODE_PATCH_ID, PATCH_LEAD_ZOHO_ID_JS, [pos[0] + 600, pos[1] + 80])
    _ensure_code_node(w, NODE_PREP_SITE_VISIT, PREP_ZOHO_SITE_VISIT_JS, [pos[0] + 400, pos[1] + 400])

    if persist:
        _append_parallel(con, "Persist Lead - Supabase", NODE_PREP_NEW)

    _append_parallel(con, "Parse Interakt Inbound", NODE_PREP_INTERAKT)

    visit = _node_by_name(w, "Create Site Visit Record")
    if visit:
        _append_parallel(con, "Create Site Visit Record", NODE_PREP_SITE_VISIT)

    if _node_by_name(w, "Webhook - Zoho Lead Backfill"):
        con["Webhook - Zoho Lead Backfill"] = {
            "main": [[{"node": NODE_PREP_BACKFILL, "type": "main", "index": 0}]]
        }

    _wire_crm_upsert_chain(w)


def _disconnect_meta_leadgen_zoho(w: dict) -> None:
    process = _node_by_name(w, "Process Meta Leadgen")
    if not process:
        return
    con = w.setdefault("connections", {})
    drop = {"Attach Zoho Signing - Leadgen", "Forward Meta Leadgen to Zoho"}
    row = con.setdefault("Process Meta Leadgen", {}).setdefault("main", [[]])[0]
    row[:] = [e for e in row if isinstance(e, dict) and e.get("node") not in drop]
    targets = {e.get("node") for e in row}
    if "Forward Meta Lead Capture" not in targets:
        row.append({"node": "Forward Meta Lead Capture", "type": "main", "index": 0})


def patch_zoho_lead_sync(w: dict) -> dict:
    w = deepcopy(w)
    _set_js(w, NODE_PREP_NEW, PREP_ZOHO_NEW_LEAD_JS)
    _set_js(w, NODE_PREP_PAYLOAD, PREP_ZOHO_PAYLOAD_JS)
    _set_js(w, NODE_PREP_BACKFILL, PREP_ZOHO_BACKFILL_JS)
    _set_js(w, NODE_UPSERT, ZOHO_CRM_UPSERT_JS)
    _set_js(w, NODE_SYNC_LOG, PREP_ZOHO_SYNC_LOG_JS)
    _disconnect_bothooks(w)
    _disconnect_meta_leadgen_zoho(w)
    _wire_direct_crm_paths(w)
    return w


def main() -> None:
    import sys

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    w = patch_zoho_lead_sync(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
