#!/usr/bin/env python3
"""
Log ALL Interakt webhook messages to Supabase `messages` (chatbot + customer + API).

Runs in parallel from Webhook - Interakt Inbound — must respond within 3s (Interakt limit).
Uses dashboard internal ingest when DASHBOARD_INGEST_URL + INTERNAL_INGEST_SECRET are set,
else writes directly to Supabase REST (same as Log Outbound Message).

Enable in Interakt → Settings → Developer Settings → Webhooks:
  - Message received from customers
  - Template messages sent via API (Sent)
  - Others / automation events if available on your plan
"""

from __future__ import annotations

import copy
import json
import uuid
from typing import Any

MARKER = "[ivvlyn] interakt message logging"

LOG_INTERAKT_WEBHOOK_JS = rf"""// {MARKER}
const raw = $('Webhook - Interakt Inbound').first()?.json || {{}};
const body = raw.body || raw;
const eventType = String(body.type || '').trim();
const data = body.data || {{}};
const customer = data.customer || {{}};
const msg = data.message || {{}};
const traits = customer.traits || {{}};

const clean = (v) => String(v ?? '').trim();
const digits = (v) => clean(v).replace(/\\D/g, '');

let phone = digits(customer.channel_phone_number || traits.phone || traits.phone_number || '');
if (phone.length === 10) phone = '91' + phone;

const tpl = msg.template || {{}};
const tplBody = Array.isArray(tpl.body)
  ? tpl.body.map((b) => clean(b?.text)).filter(Boolean).join(' ')
  : clean(tpl.body || '');

function looksLikeOpaqueToken(s) {{
  const t = clean(s);
  return t.length > 80 && t.includes('.') && /^[A-Za-z0-9._-]+$/.test(t);
}}

function formatTemplateComponents(raw) {{
  const s = clean(raw);
  if (!s.startsWith('[{{')) return s;
  try {{
    const arr = JSON.parse(s);
    if (!Array.isArray(arr)) return s;
    const parts = [];
    for (const comp of arr) {{
      if (comp?.type === 'body' && Array.isArray(comp.parameters)) {{
        const texts = comp.parameters
          .filter((p) => p && p.type === 'text' && p.text)
          .map((p) => clean(p.text))
          .filter((t) => t && !looksLikeOpaqueToken(t));
        if (texts.length) parts.push(texts.join(' — '));
      }}
      if (comp?.type === 'button' && comp.sub_type === 'url') {{
        parts.push('[More Info]');
      }}
    }}
    return parts.length ? parts.join('\\n') : s;
  }} catch (e) {{
    return s;
  }}
}}

const text = formatTemplateComponents(
  clean(msg.message || msg.body || msg.text || tplBody || msg.message_content || '')
);

if (!text) {{
  return [{{ json: {{ skip: true, reason: 'no_text', interakt_type: eventType }} }}];
}}
if (!phone) {{
  return [{{ json: {{ skip: true, reason: 'no_phone', interakt_type: eventType }} }}];
}}

const inbound = eventType === 'message_received';
// Customer inbound is logged by Log Inbound Message — skip here to prevent double rows.
if (inbound) {{
  return [{{ json: {{ skip: true, reason: 'inbound_logged_elsewhere', interakt_type: eventType }} }}];
}}
const direction = inbound ? 'inbound' : 'outbound';
let sender_type = inbound ? 'lead' : 'interakt_bot';

if (!inbound) {{
  const cb = clean(msg.callback_data || msg.callbackData || data.callback_data || data.callbackData || '');
  const meta = JSON.stringify(msg.meta_data || msg.meta || {{}}).toLowerCase();
  if (cb.toLowerCase().includes('vaani') || cb.toLowerCase().includes('ivvlyn') || meta.includes('vaani') || meta.includes('ivvlyn')) {{
    sender_type = 'vaani_ai';
  }}
  const rawBody = clean(msg.message || msg.body || msg.text || tplBody || msg.message_content || '');
  if (sender_type === 'interakt_bot' || (rawBody.startsWith('[{{') && rawBody.includes('"type"'))) {{
    return [{{ json: {{ skip: true, reason: 'outbound_interakt_echo', interakt_type: eventType }} }}];
  }}
}}

const providerId = clean(msg.id || msg.message_id || '');
const createdAt = clean(msg.created_at_utc || msg.created_at || data.created_at_utc || '') || $now.toISO();
const clientId = clean($env.SSP_CLIENT_ID || $env.CLIENT_ID || '370d4053-be24-4368-8f8b-68d8d9da4b03');

const ingestUrl = clean($env.DASHBOARD_INGEST_URL || $env.IVVLYN_DASHBOARD_URL || '');
const ingestSecret = clean($env.INTERNAL_INGEST_SECRET || '');

async function postJson(url, headers, payload) {{
  return await this.helpers.httpRequest({{
    method: 'POST',
    url,
    headers,
    body: payload,
    json: true,
    timeout: 8000,
  }});
}}

const trimSlash = (u) => {{
  const s = String(u || '');
  return s.endsWith('/') ? s.slice(0, -1) : s;
}};

try {{
  if (ingestUrl && ingestSecret) {{
    const base = trimSlash(ingestUrl);
    const out = await postJson.call(this, `${{base}}/api/internal/ingest/interakt-message`, {{
      Authorization: `Bearer ${{ingestSecret}}`,
      'Content-Type': 'application/json',
    }}, {{
      client_id: clientId,
      phone,
      message_body: text,
      direction,
      sender_type,
      provider_message_id: providerId,
      created_at: createdAt,
      interakt_type: eventType,
    }});
    return [{{ json: {{ logged: true, via: 'dashboard', interakt_type: eventType, out }} }}];
  }}

  const supabaseUrl = clean($env.SUPABASE_URL || '');
  const key = clean($env.SUPABASE_SERVICE_KEY || '');
  if (!supabaseUrl || !key) {{
    return [{{ json: {{ skip: true, reason: 'no_supabase', interakt_type: eventType }} }}];
  }}

  const variants = new Set([phone, '+' + phone]);
  if (phone.startsWith('91') && phone.length > 10) variants.add(phone.slice(2));
  const enc = (x) => encodeURIComponent(String(x));
  const orExpr = [...variants].filter(Boolean).map((v) => `phone.eq.${{enc(v)}}`).join(',');
  const leadFilter = `client_id=eq.${{enc(clientId)}}&or=(${{orExpr}})`;

  const leadRows = await this.helpers.httpRequest({{
    method: 'GET',
    url: `${{trimSlash(supabaseUrl)}}/rest/v1/leads?${{leadFilter}}&select=id,lead_id&limit=1`,
    headers: {{
      apikey: key,
      Authorization: `Bearer ${{key}}`,
    }},
    json: true,
    timeout: 8000,
  }});

  let lead = Array.isArray(leadRows) ? (leadRows[0] || null) : null;
  const retryDelays = [1500, 3000, 5000];
  for (const delayMs of retryDelays) {{
    if (lead?.id) break;
    await new Promise((r) => setTimeout(r, delayMs));
    const retryRows = await this.helpers.httpRequest({{
      method: 'GET',
      url: `${{trimSlash(supabaseUrl)}}/rest/v1/leads?${{leadFilter}}&select=id,lead_id&limit=1`,
      headers: {{ apikey: key, Authorization: `Bearer ${{key}}` }},
      json: true,
      timeout: 8000,
    }});
    lead = Array.isArray(retryRows) ? (retryRows[0] || null) : null;
  }}
  if (!lead?.id) {{
    return [{{ json: {{ skip: true, reason: 'lead_not_found', interakt_type: eventType, phone }} }}];
  }}

  if (providerId) {{
    const existing = await this.helpers.httpRequest({{
      method: 'GET',
      url: `${{trimSlash(supabaseUrl)}}/rest/v1/messages?provider_message_id=eq.${{enc(providerId)}}&select=id&limit=1`,
      headers: {{ apikey: key, Authorization: `Bearer ${{key}}` }},
      json: true,
      timeout: 8000,
    }});
    if (Array.isArray(existing) && existing.length) {{
      return [{{ json: {{ logged: true, duplicate: true, interakt_type: eventType }} }}];
    }}
  }}

  await postJson.call(this, `${{trimSlash(supabaseUrl)}}/rest/v1/messages`, {{
    apikey: key,
    Authorization: `Bearer ${{key}}`,
    'Content-Type': 'application/json',
    Prefer: 'return=minimal',
  }}, {{
    lead_id: lead.id,
    channel: 'whatsapp',
    sender_type,
    message_body: text,
    direction,
    provider_message_id: providerId || null,
    created_at: createdAt,
  }});

  return [{{ json: {{ logged: true, via: 'supabase', interakt_type: eventType, lead_id: lead.lead_id }} }}];
}} catch (e) {{
  return [{{ json: {{ skip: true, reason: 'error', message: String(e?.message || e), interakt_type: eventType }} }}];
}}
"""


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def _append_parallel(con: dict, source: str, target: str) -> None:
    outs = con.setdefault(source, {}).setdefault("main", [[]])
    if not outs:
        outs.append([])
    branch = outs[0]
    if any(e.get("node") == target for e in branch):
        return
    branch.append({"node": target, "type": "main", "index": 0})


def patch_interakt_message_logging(w: dict) -> dict:
    existing = _node_by_name(w, "Log Interakt Webhook Message")
    if existing:
        existing.setdefault("parameters", {})["jsCode"] = LOG_INTERAKT_WEBHOOK_JS
        existing["onError"] = "continueRegularOutput"
    else:
        wh = _node_by_name(w, "Webhook - Interakt Inbound")
        pos = wh.get("position") if wh else [0, 0]
        w.setdefault("nodes", []).append(
            {
                "parameters": {"jsCode": LOG_INTERAKT_WEBHOOK_JS},
                "id": str(uuid.uuid4()),
                "name": "Log Interakt Webhook Message",
                "type": "n8n-nodes-base.code",
                "typeVersion": 2,
                "position": [pos[0] + 220, pos[1] + 180],
                "onError": "continueRegularOutput",
            }
        )

    con = w.setdefault("connections", {})
    _append_parallel(con, "Webhook - Interakt Inbound", "Log Interakt Webhook Message")
    return w


if __name__ == "__main__":
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    wf = json.loads(path.read_text(encoding="utf-8"))
    patch_interakt_message_logging(wf)
    sys.stdout.write(json.dumps(wf))
