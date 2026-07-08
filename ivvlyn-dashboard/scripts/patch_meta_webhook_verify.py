#!/usr/bin/env python3
"""Meta webhook: GET verify + POST leadgen (Lead Ads) + route other events to Meta Router."""

from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

_SCRIPT_DIR = Path(__file__).resolve().parent


def meta_form_project_js() -> str:
    return (_SCRIPT_DIR / "meta_form_project_map.js").read_text(encoding="utf-8")

VERIFY_MARKER = "[ivvlyn] meta webhook verify v1"
LEADGEN_MARKER = "[ivvlyn] meta leadgen v5 supabase-slug-broker"

WEBHOOK_NAME = "Meta Webhook"
HANDLE_NAME = "Handle Verification"
IF_VERIFY_NAME = "Meta Verify?"
RESPOND_VERIFY_NAME = "Respond to Webhook"
PARSE_POST_NAME = "Parse Meta POST"
RESPOND_POST_NAME = "Respond Meta POST OK"
IF_LEADGEN_NAME = "Meta Is Leadgen?"
PROCESS_LEADGEN_NAME = "Process Meta Leadgen"
FORWARD_LEADGEN_NAME = "Forward Meta Lead Capture"
IDENTIFY_NAME = "Identify Event"

HANDLE_VERIFICATION_JS = (
    f"// {VERIFY_MARKER}\n"
    "const items = $input.all();\n"
    "const results = [];\n"
    "const expected = String($env.META_VERIFY_TOKEN || '').trim();\n"
    "for (const item of items) {\n"
    "  const query = item.json.query || {};\n"
    "  const body = item.json.body || {};\n"
    "  const challenge = query['hub.challenge'] || body['hub.challenge'] || '';\n"
    "  const mode = query['hub.mode'] || body['hub.mode'] || '';\n"
    "  const token = query['hub.verify_token'] || body['hub.verify_token'] || '';\n"
    "  const isVerification = mode === 'subscribe' && !!expected && token === expected;\n"
    "  results.push({ json: { ...item.json, challenge, isVerification } });\n"
    "}\n"
    "return results;"
)

PARSE_META_POST_JS = (
    f"// {LEADGEN_MARKER}\n"
    "const raw = $input.first().json;\n"
    "const body = raw.body || raw;\n"
    "const entry = (body && body.entry && body.entry[0]) || {};\n"
    "const change = (entry.changes && entry.changes[0]) || {};\n"
    "const field = String(change.field || '').toLowerCase();\n"
    "const value = change.value || {};\n"
    "const leadgenId = String(value.leadgen_id || '').trim();\n"
    "const isLeadgen = field === 'leadgen' && !!leadgenId;\n"
    "return [{ json: {\n"
    "  ...raw,\n"
    "  isLeadgen,\n"
    "  leadgen_id: leadgenId,\n"
    "  page_id: String(value.page_id || entry.id || '').trim(),\n"
    "  form_id: String(value.form_id || '').trim(),\n"
    "  ad_id: String(value.ad_id || '').trim(),\n"
    "  adgroup_id: String(value.adgroup_id || '').trim(),\n"
    "  meta_webhook_object: String(body.object || ''),\n"
    "} }];"
)

_META_JS = meta_form_project_js()

PROCESS_META_LEADGEN_JS = (
    f"// {LEADGEN_MARKER}\n"
    + _META_JS
    + "\n"
    "const item = $input.first().json;\n"
    "const leadgenId = String(item.leadgen_id || '').trim();\n"
    "if (!leadgenId) throw new Error('meta_leadgen_missing_id');\n"
    "\n"
    "async function http(opts) {\n"
    "  try {\n"
    "    return await this.helpers.httpRequest({ ...opts, json: true });\n"
    "  } catch (e) {\n"
    "    const body = e?.response?.body;\n"
    "    const detail = typeof body === 'object' ? JSON.stringify(body) : String(body || e?.message || e);\n"
    "    throw new Error('meta_graph_http_failed: ' + detail.slice(0, 500));\n"
    "  }\n"
    "}\n"
    "\n"
    "async function resolveClient(pageId) {\n"
    "  const fallback = String($env.SSP_CLIENT_ID || $env.META_LEAD_CLIENT_ID || '').trim();\n"
    "  const supabaseUrl = String($env.SUPABASE_URL || '').replace(/\\/$/, '');\n"
    "  const key = $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY;\n"
    "  if (!pageId || !supabaseUrl || !key) return { client_id: fallback, facebook_access_token: '' };\n"
    "  try {\n"
    "    const rows = await http.call(this, {\n"
    "      method: 'GET',\n"
    "      url: `${supabaseUrl}/rest/v1/clients?facebook_page_id=eq.${encodeURIComponent(pageId)}&select=id,facebook_access_token&limit=1`,\n"
    "      headers: { apikey: key, Authorization: `Bearer ${key}` },\n"
    "    });\n"
    "    const row = Array.isArray(rows) ? (rows[0] || {}) : (rows || {});\n"
    "    return {\n"
    "      client_id: String(row.id || fallback).trim() || fallback,\n"
    "      facebook_access_token: String(row.facebook_access_token || '').trim(),\n"
    "    };\n"
    "  } catch (e) {\n"
    "    return { client_id: fallback, facebook_access_token: '' };\n"
    "  }\n"
    "}\n"
    "\n"
    "async function resolveProjectFromSupabaseFormId(formId, clientId) {\n"
    "  const supabaseUrl = String($env.SUPABASE_URL || '').replace(/\\/$/, '');\n"
    "  const key = $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY;\n"
    "  if (!formId || !supabaseUrl || !key || !clientId) return null;\n"
    "  try {\n"
    "    const rows = await http.call(this, {\n"
    "      method: 'GET',\n"
    "      url: `${supabaseUrl}/rest/v1/projects?client_id=eq.${encodeURIComponent(clientId)}&meta_form_ids=cs.%7B${encodeURIComponent(formId)}%7D&select=display_name,name,description,location_text,brochure_url&limit=1`,\n"
    "      headers: { apikey: key, Authorization: `Bearer ${key}` },\n"
    "    });\n"
    "    const row = Array.isArray(rows) ? (rows[0] || {}) : (rows || {});\n"
    "    const slug = String(row.name || '').trim();\n"
    "    const display = String(row.display_name || row.name || '').trim();\n"
    "    if (!slug && !display) return null;\n"
    "    return {\n"
    "      slug,\n"
    "      display: display || slug,\n"
    "      isBroker: slug === 'brokers-form',\n"
    "      description: String(row.description || '').trim(),\n"
    "      location_text: String(row.location_text || '').trim(),\n"
    "      brochure_url: String(row.brochure_url || '').trim(),\n"
    "    };\n"
    "  } catch (e) {\n"
    "    return null;\n"
    "  }\n"
    "}\n"
    "\n"
    "function normalizePhone(raw) {\n"
    "  let d = String(raw || '').replace(/\\D/g, '');\n"
    "  if (d.length === 11 && d.startsWith('1') && /^[6-9]\\d{9}$/.test(d.slice(1))) d = d.slice(1);\n"
    "  if (d.length === 13 && d.startsWith('911') && /^[6-9]\\d{9}$/.test(d.slice(3))) d = '91' + d.slice(3);\n"
    "  if (d.length === 10 && /^[6-9]/.test(d)) d = '91' + d;\n"
    "  return d;\n"
    "}\n"
    "\n"
    "const pageId = String(item.page_id || '').trim();\n"
    "const client = await resolveClient.call(this, pageId);\n"
    "const clientId = String(client.client_id || '').trim();\n"
    "if (!clientId) throw new Error('meta_leadgen_missing_client_id');\n"
    "\n"
    "const token = String(\n"
    "  $env.META_PAGE_ACCESS_TOKEN || client.facebook_access_token || $env.META_ACCESS_TOKEN || ''\n"
    ").trim();\n"
    "if (!token) throw new Error('meta_leadgen_missing_page_access_token');\n"
    "\n"
    "const graphVersion = String($env.META_GRAPH_VERSION || 'v21.0').trim();\n"
    "const fields = 'created_time,field_data,ad_id,form_id,adset_id,campaign_id';\n"
    "const leadData = await http.call(this, {\n"
    "  method: 'GET',\n"
    "  url: `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(leadgenId)}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(token)}`,\n"
    "});\n"
    "if (!leadData || leadData.error) {\n"
    "  throw new Error('meta_leadgen_graph_error: ' + JSON.stringify(leadData?.error || leadData).slice(0, 500));\n"
    "}\n"
    "\n"
    "const fd = leadData.field_data || [];\n"
    "const formId = String(item.form_id || leadData.form_id || '').trim();\n"
    "const name = metaFieldVal(fd, ['full name', 'full_name', 'name']) || 'Lead';\n"
    "const phone = normalizePhone(metaFieldVal(fd, ['phone number', 'phone_number', 'phone', 'mobile', 'contact_number', 'whatsapp']));\n"
    "if (!phone || phone.length < 12) throw new Error('meta_leadgen_no_phone_in_form');\n"
    "const email = metaFieldVal(fd, ['email', 'email address', 'email_address', 'e-mail']);\n"
    "const city = metaFieldVal(fd, ['city', 'location', 'preferred location', 'preferred_location', 'town', 'near navlakha', 'near navlakha?']);\n"
    "const budget = metaFieldVal(fd, ['budget', 'price_range', 'investment_budget']);\n"
    "const bhk = metaFieldVal(fd, ['bhk', 'configuration', 'bedroom', 'bedrooms']);\n"
    "const propertyType = metaExtractPropertyType(fd);\n"
    "\n"
    "let resolvedDb = await resolveProjectFromSupabaseFormId.call(this, formId, clientId);\n"
    "let project = (resolvedDb && resolvedDb.display) ? resolvedDb.display : '';\n"
    "let projectSlug = (resolvedDb && resolvedDb.slug) ? resolvedDb.slug : '';\n"
    "let isBroker = !!(resolvedDb && resolvedDb.isBroker);\n"
    "if (!project) project = metaResolveProjectFromLeadForm(formId, fd);\n"
    "if (!projectSlug) projectSlug = metaResolveProjectSlugFromFormId(formId);\n"
    "const mappedForm = metaFormMapEntry(formId);\n"
    "if (!isBroker && mappedForm && mappedForm.formKind === 'brokers') isBroker = true;\n"
    "if (isBroker) project = 'Brokers Form';\n"
    "const propertyInterest = metaResolvePropertyInterest(fd, isBroker ? 'Broker / Channel partner' : (project || propertyType));\n"
    "\n"
    "const messageParts = ['Meta Lead Form submission'];\n"
    "if (name && name !== 'Lead') messageParts.push('Name: ' + name);\n"
    "if (city) messageParts.push('City: ' + city);\n"
    "if (email) messageParts.push('Email: ' + email);\n"
    "if (project) messageParts.push('Project: ' + project);\n"
    "if (propertyType && propertyType !== project) messageParts.push('Property type: ' + propertyType);\n"
    "if (budget) messageParts.push('Budget: ' + budget);\n"
    "\n"
    "const created = leadData.created_time;\n"
    "const ts = typeof created === 'number'\n"
    "  ? new Date(created * 1000).toISOString()\n"
    "  : (created ? new Date(created).toISOString() : new Date().toISOString());\n"
    "\n"
    "return [{ json: {\n"
    "  event: 'lead_capture',\n"
    "  schema_version: '1.0',\n"
    "  client_id: clientId,\n"
    "  name,\n"
    "  full_name: name,\n"
    "  phone,\n"
    "  phone_number: phone,\n"
    "  email,\n"
    "  message: messageParts.join('. '),\n"
    "  text: messageParts.join('. '),\n"
    "  source: 'meta_lead_form',\n"
    "  channel: 'facebook',\n"
    "  preferred_channel: 'whatsapp',\n"
    "  project: project || '',\n"
    "  primary_project_name: project || '',\n"
    "  project_slug: projectSlug || '',\n"
    "  property_interest: propertyInterest || project || '',\n"
    "  budget: budget || '',\n"
    "  bhk_preference: bhk || propertyType || '',\n"
    "  location_preference: city || '',\n"
    "  city: city || '',\n"
    "  form_id: formId,\n"
    "  ad_id: String(item.ad_id || leadData.ad_id || ''),\n"
    "  campaign: String(leadData.campaign_id || ''),\n"
    "  extra: {\n"
    "    meta_leadgen_id: leadgenId,\n"
    "    page_id: pageId,\n"
    "    form_id: formId,\n"
    "    project_slug: projectSlug || '',\n"
    "    form_kind: isBroker ? 'brokers' : '',\n"
    "    property_type: propertyType || '',\n"
    "    adgroup_id: String(item.adgroup_id || leadData.adset_id || ''),\n"
    "    campaign_id: String(leadData.campaign_id || ''),\n"
    "  },\n"
    "  timestamp: ts,\n"
    "} }];"
)

FORWARD_LEAD_CAPTURE_URL = (
    "={{ String($env.N8N_WEBHOOK_BASE || $env.N8N_BASE_URL || 'https://n8n.ivvlin.com')"
    ".replace(/\\/$/, '') + '/webhook/lead-capture' }}"
)


def _node_by_name(w: dict, name: str) -> dict[str, Any] | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def _upsert_code_node(
    w: dict,
    name: str,
    js_code: str,
    position: list[int],
    *,
    node_id: str | None = None,
) -> dict[str, Any]:
    existing = _node_by_name(w, name)
    if existing:
        existing.setdefault("parameters", {})["jsCode"] = js_code
        return existing
    node = {
        "parameters": {"jsCode": js_code},
        "id": node_id or str(uuid.uuid4()),
        "name": name,
        "type": "n8n-nodes-base.code",
        "typeVersion": 2,
        "position": position,
    }
    w.setdefault("nodes", []).append(node)
    return node


def _upsert_if_node(
    w: dict,
    name: str,
    left_value: str,
    position: list[int],
) -> dict[str, Any]:
    existing = _node_by_name(w, name)
    if existing:
        return existing
    node = {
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
                        "leftValue": left_value,
                        "operator": {"type": "boolean", "operation": "true"},
                    }
                ],
                "combinator": "and",
            },
            "options": {},
        },
        "id": str(uuid.uuid4()),
        "name": name,
        "type": "n8n-nodes-base.if",
        "typeVersion": 2.3,
        "position": position,
    }
    w.setdefault("nodes", []).append(node)
    return node


def _upsert_respond_post(w: dict, position: list[int]) -> dict[str, Any]:
    existing = _node_by_name(w, RESPOND_POST_NAME)
    if existing:
        return existing
    node = {
        "parameters": {
            "respondWith": "json",
            "responseBody": '={{ JSON.stringify({ ok: true, received: true, leadgen: !!$json.isLeadgen }) }}',
            "options": {"responseCode": 200},
        },
        "id": str(uuid.uuid4()),
        "name": RESPOND_POST_NAME,
        "type": "n8n-nodes-base.respondToWebhook",
        "typeVersion": 1.5,
        "position": position,
    }
    w.setdefault("nodes", []).append(node)
    return node


def _upsert_forward_leadgen(w: dict, position: list[int]) -> dict[str, Any]:
    existing = _node_by_name(w, FORWARD_LEADGEN_NAME)
    if existing:
        existing.setdefault("parameters", {})["method"] = "POST"
        existing["parameters"]["url"] = FORWARD_LEAD_CAPTURE_URL
        existing["parameters"]["sendBody"] = True
        existing["parameters"]["specifyBody"] = "json"
        existing["parameters"]["jsonBody"] = "={{ $json }}"
        existing["type"] = "n8n-nodes-base.httpRequest"
        existing["typeVersion"] = 4.4
        existing["onError"] = "continueRegularOutput"
        return existing
    node = {
        "parameters": {
            "method": "POST",
            "url": FORWARD_LEAD_CAPTURE_URL,
            "sendHeaders": True,
            "headerParameters": {
                "parameters": [{"name": "Content-Type", "value": "application/json"}]
            },
            "sendBody": True,
            "specifyBody": "json",
            "jsonBody": "={{ $json }}",
            "options": {},
        },
        "id": str(uuid.uuid4()),
        "name": FORWARD_LEADGEN_NAME,
        "type": "n8n-nodes-base.httpRequest",
        "typeVersion": 4.4,
        "position": position,
        "onError": "continueRegularOutput",
    }
    w.setdefault("nodes", []).append(node)
    return node


def patch_meta_webhook_verify(w: dict) -> dict:
    webhook = _node_by_name(w, WEBHOOK_NAME)
    if not webhook:
        return w

    base_x, base_y = -672, 6672

    params = webhook.setdefault("parameters", {})
    params["path"] = "meta-webhook"
    params["responseMode"] = "responseNode"
    params["httpMethod"] = "GET,POST"

    handle = _node_by_name(w, HANDLE_NAME)
    if handle:
        handle.setdefault("parameters", {})["jsCode"] = HANDLE_VERIFICATION_JS

    respond_verify = _node_by_name(w, RESPOND_VERIFY_NAME)
    if respond_verify:
        respond_verify.setdefault("parameters", {})["respondWith"] = "text"
        respond_verify.setdefault("parameters", {})["responseBody"] = "={{ $json.challenge }}"
        respond_verify.setdefault("parameters", {}).setdefault("options", {})["responseCode"] = 200

    _upsert_if_node(w, IF_VERIFY_NAME, "={{ $json.isVerification }}", [base_x + 112, base_y])
    _upsert_code_node(w, PARSE_POST_NAME, PARSE_META_POST_JS, [base_x + 224, base_y - 48])
    _upsert_respond_post(w, [base_x + 224, base_y + 96])
    _upsert_if_node(w, IF_LEADGEN_NAME, "={{ $json.isLeadgen }}", [base_x + 336, base_y - 48])
    _upsert_code_node(w, PROCESS_LEADGEN_NAME, PROCESS_META_LEADGEN_JS, [base_x + 448, base_y - 144])
    _upsert_forward_leadgen(w, [base_x + 672, base_y - 144])

    con = w.setdefault("connections", {})
    con[WEBHOOK_NAME] = {"main": [[{"node": HANDLE_NAME, "type": "main", "index": 0}]]}
    con[HANDLE_NAME] = {"main": [[{"node": IF_VERIFY_NAME, "type": "main", "index": 0}]]}
    con[IF_VERIFY_NAME] = {
        "main": [
            [{"node": RESPOND_VERIFY_NAME, "type": "main", "index": 0}],
            [{"node": PARSE_POST_NAME, "type": "main", "index": 0}],
        ]
    }
    con[PARSE_POST_NAME] = {
        "main": [
            [
                {"node": RESPOND_POST_NAME, "type": "main", "index": 0},
                {"node": IF_LEADGEN_NAME, "type": "main", "index": 0},
            ]
        ]
    }
    con[IF_LEADGEN_NAME] = {
        "main": [
            [{"node": PROCESS_LEADGEN_NAME, "type": "main", "index": 0}],
            [{"node": IDENTIFY_NAME, "type": "main", "index": 0}],
        ]
    }
    con[PROCESS_LEADGEN_NAME] = {
        "main": [[{"node": FORWARD_LEADGEN_NAME, "type": "main", "index": 0}]]
    }

    for n in w.get("nodes", []):
        if n.get("type") != "n8n-nodes-base.stickyNote":
            continue
        content = str(n.get("parameters", {}).get("content") or "")
        if "WORKFLOW 0: Meta Router" not in content:
            continue
        if LEADGEN_MARKER in content:
            break
        n["parameters"]["content"] = (
            content.rstrip()
            + f"\n\n{VERIFY_MARKER}\n"
            + "Callback: https://n8n.ivvlin.com/webhook/meta-webhook\n"
            + "Verify token env: META_VERIFY_TOKEN\n"
            + f"\n{LEADGEN_MARKER}\n"
            + "Lead Ads: subscribe Page field `leadgen` → fetch Graph API → lead-capture\n"
            + "Env: META_PAGE_ACCESS_TOKEN, SSP_CLIENT_ID (or clients.facebook_page_id lookup)\n"
            + "POST flow: Parse Meta POST → ack + leadgen branch OR Identify Event (DM/WA)"
        )
        break

    return w


if __name__ == "__main__":
    import sys

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    wf = json.loads(path.read_text(encoding="utf-8"))
    patch_meta_webhook_verify(wf)
    sys.stdout.write(json.dumps(wf))
