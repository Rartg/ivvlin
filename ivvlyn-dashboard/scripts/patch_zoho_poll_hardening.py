#!/usr/bin/env python3
"""Hardening for the Zoho Lead Poll Trigger path."""

from __future__ import annotations

import copy
import json
import sys
from pathlib import Path
from typing import Any

MARKER = "[ivvlyn] zoho poll hardening v1"


PREP_TOKEN_JS = f"""// {MARKER}
const refreshToken = String($env.ZOHO_REFRESH_TOKEN || '').trim();
const clientId = String($env.ZOHO_CLIENT_ID || '').trim();
const clientSecret = String($env.ZOHO_CLIENT_SECRET || '').trim();
const accountsDomain = String($env.ZOHO_ACCOUNTS_DOMAIN || 'https://accounts.zoho.in').trim().replace(/\\/$/, '');

if (!refreshToken || !clientId || !clientSecret) {{
  return [{{ json: {{ skip_zoho_poll: true, reason: 'zoho_credentials_missing' }} }}];
}}

return [{{ json: {{
  refresh_token: refreshToken,
  client_id: clientId,
  client_secret: clientSecret,
  accounts_domain: accountsDomain,
  skip_zoho_poll: false
}} }}];
"""


PREP_READ_JS = f"""// {MARKER}
const input = $input.first().json || {{}};
if (input.skip_zoho_poll) return [];
if (input.error) return [];

const accessToken = String(input.access_token || $env.ZOHO_ACCESS_TOKEN || '').trim();
if (!accessToken) return [];

const now = new Date();
const from = new Date(now.getTime() - 20 * 60 * 1000);
const modifiedSince = from.toISOString().replace('T', ' ').split('.')[0];
let apiDomain = String($env.ZOHO_CRM_API_DOMAIN || 'https://www.zohoapis.in').trim().replace(/\\/$/, '');
if (!/\\/crm\\/v\\d+$/i.test(apiDomain)) apiDomain += '/crm/v2';

return [{{ json: {{
  access_token: accessToken,
  modified_since: modifiedSince,
  api_domain: apiDomain
}} }}];
"""


PROCESS_LEADS_JS = f"""// {MARKER}
const resp = $input.first().json || {{}};
if (resp.error || resp.status === 'error') return [];
const rawLeads = Array.isArray(resp.data) ? resp.data : [];
if (!rawLeads.length) return [];

function clean(v) {{ return String(v ?? '').trim(); }}
function phone(v) {{
  let d = clean(v).replace(/\\D/g, '');
  d = d.replace(/^0+/, '');
  if (d.length === 10 && /^[6-9]/.test(d)) d = '91' + d;
  if (d.startsWith('9191') && d.length === 14) d = d.slice(2);
  return /^91[6-9]\\d{{9}}$/.test(d) ? d : '';
}}
function firstNonEmpty(...vals) {{
  for (const v of vals) {{
    const s = clean(v);
    if (s) return s;
  }}
  return '';
}}
function sourceOf(lead) {{
  const raw = clean(lead.Lead_Source || lead.Source || '').toLowerCase();
  if (raw.includes('web')) return 'website';
  if (raw.includes('meta') || raw.includes('facebook')) return 'meta_ads';
  if (raw.includes('ctwa') || raw.includes('whatsapp')) return 'ctwa';
  if (raw.includes('instagram')) return 'instagram';
  return 'zoho';
}}
function projectOf(lead) {{
  const desc = clean(lead.Description);
  const m = desc.match(/project[:\\s]+([^\\n]+)/i);
  return firstNonEmpty(m && m[1], lead.Project, lead.Project_Interest, lead.Company, 'Sarthak Singapore');
}}

const clientId = clean($env.SSP_CLIENT_ID || $env.DEFAULT_CLIENT_ID || '');
const results = [];
const seen = new Set();
for (const lead of rawLeads) {{
  if (!lead || typeof lead !== 'object') continue;
  const normalizedPhone = phone(firstNonEmpty(lead.Phone, lead.Mobile, lead.Mobile_Number, lead.Phone_Number));
  if (!normalizedPhone) continue;
  const zohoLeadId = clean(lead.id || lead.Id || lead.ID);
  const dedupeKey = zohoLeadId || normalizedPhone;
  if (seen.has(dedupeKey)) continue;
  seen.add(dedupeKey);
  const first = clean(lead.First_Name);
  const last = clean(lead.Last_Name);
  const name = firstNonEmpty([first, last].filter(Boolean).join(' '), lead.Full_Name, lead.Lead_Name, 'Zoho Lead');
  const source = sourceOf(lead);
  results.push({{ json: {{
    zoho_lead_id: zohoLeadId,
    name,
    phone: normalizedPhone,
    email: clean(lead.Email),
    source,
    zoho_source_raw: clean(lead.Lead_Source || lead.Source),
    campaign: firstNonEmpty(lead.Campaign_Name, lead.Campaign, lead.Lead_Source),
    project: projectOf(lead),
    budget: clean(lead.Annual_Revenue || lead.Budget || ''),
    message: firstNonEmpty(lead.Description, 'Lead from Zoho CRM'),
    assigned_to: clean(lead.Owner && lead.Owner.name) || 'unassigned',
    zoho_status: clean(lead.Lead_Status) || 'new',
    zoho_modified: clean(lead.Modified_Time) || new Date().toISOString(),
    channel: source === 'instagram' ? 'instagram' : 'whatsapp',
    client_id: clientId
  }} }});
}}
return results;
"""


DEDUP_JS = f"""// {MARKER}
const items = $input.all();
const results = [];
for (const item of items) {{
  const existing = item.json;
  let lead = {{}};
  try {{
    lead = $('Process Zoho Leads').item.json || {{}};
  }} catch (e) {{
    lead = item.json || {{}};
  }}
  const rows = Array.isArray(existing) ? existing : (Array.isArray(existing.data) ? existing.data : []);
  const found = rows.find((r) => r && (r.id || r.lead_id)) || null;
  results.push({{ json: {{
    ...lead,
    already_in_supabase: !!found,
    existing_id: found?.id || null,
    existing_lead_id: found?.lead_id || null,
    existing_stage: found?.stage || null,
    existing_status: found?.status || null,
    existing_zoho_lead_id: found?.zoho_lead_id || null
  }} }});
}}
return results;
"""


CREATE_BODY = (
    "={{ (function(){ "
    f"/* {MARKER} */ "
    "function clean(v){ return String(v ?? '').trim(); } "
    "let phone = clean($json.phone).replace(/\\D/g, ''); "
    "if (phone.length === 10 && /^[6-9]/.test(phone)) phone = '91' + phone; "
    "if (!/^91[6-9]\\d{9}$/.test(phone)) throw new Error('zoho_poll_missing_phone'); "
    "const clientId = clean($json.client_id || $env.SSP_CLIENT_ID || $env.DEFAULT_CLIENT_ID || ''); "
    "if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)) throw new Error('zoho_poll_missing_client_id'); "
    "const leadId = clean($json.zoho_lead_id) ? ('ZL-' + clean($json.zoho_lead_id).replace(/[^a-zA-Z0-9_-]/g, '').slice(-24)) : ('ZL-' + Math.floor(100000 + Math.random() * 900000)); "
    "return { "
    "lead_id: leadId, "
    "zoho_lead_id: clean($json.zoho_lead_id), "
    "name: clean($json.name) || 'Zoho Lead', "
    "phone, "
    "email: clean($json.email), "
    "primary_source: clean($json.source) || 'zoho', "
    "source: clean($json.source) || 'zoho', "
    "campaign: clean($json.campaign), "
    "message: clean($json.message) || 'Lead from Zoho CRM', "
    "budget: clean($json.budget), "
    "score: 25, status: 'new', stage: 'new', mode: 'ai', dnd: false, follow_up_paused: false, follow_up_step: 1, "
    "assigned_to: clean($json.assigned_to) || 'unassigned', "
    "channel: clean($json.channel) || 'whatsapp', preferred_channel: clean($json.channel) || 'whatsapp', "
    "communication_line: 'vaani_new_number', vaani_managed: true, current_owner: 'vaani', lead_type: 'fresh_inbound', "
    "created_at: $now.toISO(), client_id: clientId "
    "}; "
    "})() }}"
)


PREP_TRIGGER_JS = f"""// {MARKER}
let created = $input.first().json || {{}};
if (Array.isArray(created)) created = created[0] || {{}};
if (created.error || !created.lead_id) return [];

let lead = {{}};
try {{
  lead = $('Zoho Dedup Logic').item.json || {{}};
}} catch (e) {{
  lead = {{}};
}}

return [{{ json: {{
  lead_id: created.lead_id,
  phone: created.phone || lead.phone || '',
  name: created.name || lead.name || '',
  source: lead.source || created.source || 'zoho',
  campaign: lead.campaign || created.campaign || '',
  project: lead.project || '',
  message: lead.message || created.message || 'Inquiry from Zoho CRM',
  trigger_vaani: true,
  zoho_lead_id: lead.zoho_lead_id || created.zoho_lead_id || '',
  client_id: created.client_id || lead.client_id || ''
}} }}];
"""


TRIGGER_BODY = (
    "={{ (function(){ "
    f"/* {MARKER} */ "
    "if ($json.trigger_vaani !== true) throw new Error('zoho_poll_not_triggerable'); "
    "const clientId = String($json.client_id || $env.SSP_CLIENT_ID || $env.DEFAULT_CLIENT_ID || '').trim(); "
    "if (!clientId) throw new Error('zoho_poll_missing_client_id'); "
    "return { "
    "name: $json.name, phone: $json.phone, email: $('Zoho Dedup Logic').item.json.email || '', "
    "source: $json.source || 'zoho', message: $json.message || 'Inquiry from Zoho CRM', campaign: $json.campaign || '', "
    "budget: $('Zoho Dedup Logic').item.json.budget || '', client_id: clientId, zoho_lead_id: $json.zoho_lead_id, channel: 'whatsapp' "
    "}; "
    "})() }}"
)


PREP_COUNTER_JS = f"""// {MARKER}
let lead = $input.first().json || {{}};
if (Array.isArray(lead)) lead = lead[0] || {{}};
const clientId = String(lead.client_id || '').trim();
if (!clientId || lead.error) return [];
return [{{ json: {{
  client_id: clientId,
  lead_name: lead.name || '',
  lead_phone: lead.phone || ''
}} }}];
"""


def supabase_url(path: str) -> str:
    return (
        "={{ (function(){ "
        "const base = String($env.SUPABASE_URL || $env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\\/$/, ''); "
        "if (!base) throw new Error('zoho_poll_missing_supabase_url'); "
        f"return base + '{path}'; "
        "})() }}"
    )


def find_node(workflow: dict[str, Any], name: str) -> dict[str, Any]:
    for node in workflow.get("nodes", []):
        if node.get("name") == name:
            return node
    raise KeyError(f"missing node {name}")


def patch(workflow: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(workflow)

    for name, js in (
        ("Prep Zoho Token Refresh", PREP_TOKEN_JS),
        ("Prep Zoho Read", PREP_READ_JS),
        ("Process Zoho Leads", PROCESS_LEADS_JS),
        ("Zoho Dedup Logic", DEDUP_JS),
        ("Prep Vaani Trigger", PREP_TRIGGER_JS),
        ("Prep Lead Counter Increment", PREP_COUNTER_JS),
    ):
        node = find_node(out, name)
        node.setdefault("parameters", {})["jsCode"] = js
        node["notes"] = ((node.get("notes") or "").strip() + f"\n\n{MARKER}").strip()

    refresh = find_node(out, "Zoho - Refresh Access Token")
    rp = refresh.setdefault("parameters", {})
    rp["method"] = "POST"
    rp["url"] = "={{ $('Prep Zoho Token Refresh').item.json.accounts_domain || 'https://accounts.zoho.in' }}/oauth/v2/token"
    refresh["onError"] = "continueRegularOutput"
    refresh["notes"] = ((refresh.get("notes") or "").strip() + f"\n\n{MARKER}").strip()

    create = find_node(out, "Create Lead from Zoho")
    cp = create.setdefault("parameters", {})
    cp["method"] = "POST"
    cp["url"] = supabase_url("/rest/v1/leads")
    cp["jsonBody"] = CREATE_BODY
    create["onError"] = "continueRegularOutput"
    create["notes"] = ((create.get("notes") or "").strip() + f"\n\n{MARKER}").strip()

    trigger = find_node(out, "Trigger Vaani First Message")
    tp = trigger.setdefault("parameters", {})
    tp["method"] = "POST"
    tp["url"] = "={{ String($env.N8N_WEBHOOK_BASE || $env.N8N_BASE_URL || 'https://n8n.ivvlin.com').replace(/\\/$/, '') + '/webhook/lead-capture' }}"
    tp["jsonBody"] = TRIGGER_BODY
    trigger["onError"] = "continueRegularOutput"
    trigger["notes"] = ((trigger.get("notes") or "").strip() + f"\n\n{MARKER}").strip()

    inc = find_node(out, "Increment Lead Credits Used")
    ip = inc.setdefault("parameters", {})
    ip["url"] = supabase_url("/rest/v1/rpc/increment_lead_credits")
    inc["onError"] = "continueRegularOutput"
    inc["notes"] = ((inc.get("notes") or "").strip() + f"\n\n{MARKER}").strip()

    return out


def main() -> int:
    if len(sys.argv) != 3:
        print("usage: patch_zoho_poll_hardening.py <in.json> <out.json>", file=sys.stderr)
        return 2
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2])
    workflow = json.loads(src.read_text(encoding="utf-8"))
    patched = patch(workflow)
    dst.write_text(json.dumps(patched, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"patched zoho poll hardening: {src} -> {dst}")
    print(f"nodes: {len(workflow.get('nodes', []))} -> {len(patched.get('nodes', []))}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
