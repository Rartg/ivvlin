#!/usr/bin/env python3
"""
Site Visit Manager — enrich leads with site_visits, reliable reminder timing, sent flags.

Fixes missed 24hr/2hr/no-show/post-visit messages when:
- leads.next_follow_up drifts from site_visits.scheduled_at
- hourly cron misses narrow 2-hour windows
- reminder_*_sent flags were never checked or updated
"""

from __future__ import annotations

import json
import uuid
from typing import Any

MARKER = "[ivvlyn] visit manager v2"

ENRICH_NODE = "Enrich Visit From Site Visits"
CALC_NODE = "Visit Action Calculator"
READ_LEADS_NODE = "Read Leads - Visit Manager"

MARK_24H_NODE = "Mark Visit - 24hr Sent"
MARK_2H_NODE = "Mark Visit - 2hr Sent"
MARK_NO_SHOW_NODE = "Mark Visit - No Show Sent"
MARK_POST_NODE = "Mark Visit - Post Visit Sent"

SEND_24H = "Send WhatsApp - 24hr Reminder"
SEND_2H = "Send WhatsApp - 2hr Reminder"
SEND_NO_SHOW = "Send WhatsApp - No Show"
SEND_POST = "Send WhatsApp - Post Visit"

ENRICH_JS = f"""// {MARKER}
const items = $input.all();
if (!items.length) return [];

const supabaseUrl = String($env.SUPABASE_URL || '').replace(/\\/$/, '');
const supabaseKey = String($env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY || '');
if (!supabaseUrl || !supabaseKey) throw new Error('visit_enrich_missing_supabase');

const leadIds = [...new Set(items.map((i) => String(i.json.lead_id || '').trim()).filter(Boolean))];
const visitByLead = {{}};

if (leadIds.length) {{
  const inList = leadIds.map((id) => encodeURIComponent(id)).join(',');
  const url =
    supabaseUrl +
    '/rest/v1/site_visits?lead_id=in.(' + inList + ')' +
    '&status=in.(confirmed,booked,scheduled)' +
    '&select=id,lead_id,scheduled_at,status,project_name,maps_link,reminder_24hr_sent,reminder_2hr_sent,no_show_message_sent,completed_at,feedback' +
    '&order=scheduled_at.desc';
  const rows = await this.helpers.httpRequest({{
    method: 'GET',
    url,
    headers: {{ apikey: supabaseKey, Authorization: 'Bearer ' + supabaseKey }},
    json: true,
  }});
  for (const row of Array.isArray(rows) ? rows : []) {{
    const lid = String(row.lead_id || '').trim();
    if (lid && !visitByLead[lid]) visitByLead[lid] = row;
  }}
}}

const out = [];
for (const item of items) {{
  const lead = item.json || {{}};
  const lid = String(lead.lead_id || '').trim();
  const visit = visitByLead[lid] || null;
  const scheduledAt = visit?.scheduled_at || lead.next_follow_up || null;
  out.push({{
    json: {{
      ...lead,
      visit_id: visit?.id || lead.visit_id || null,
      visit_scheduled_at: scheduledAt,
      visit_project_name: visit?.project_name || lead.primary_project_name || lead.property_interest || '',
      visit_maps_link: visit?.maps_link || lead.maps_url || '',
      visit_completed_at: visit?.completed_at || null,
      reminder_24hr_sent: !!(visit?.reminder_24hr_sent),
      reminder_2hr_sent: !!(visit?.reminder_2hr_sent),
      no_show_message_sent: !!(visit?.no_show_message_sent),
      post_visit_sent: String(visit?.feedback || '') === 'vaani_post_sent',
      next_follow_up: scheduledAt || lead.next_follow_up,
      property_interest: lead.property_interest || visit?.project_name || lead.primary_project_name || '',
      primary_project_name: lead.primary_project_name || visit?.project_name || lead.property_interest || '',
    }},
  }});
}}
return out;
"""

CALC_JS = f"""// {MARKER}
const items = $input.all();
const results = [];

for (const item of items) {{
  const lead = item.json || {{}};
  let action = 'none';

  if (lead.dnd === true || lead.mode === 'human') {{
    results.push({{ json: {{ ...lead, action: 'none' }} }});
    continue;
  }}

  const stage = String(lead.stage || '').toLowerCase();
  const visitAtRaw = lead.visit_scheduled_at || lead.next_follow_up;
  const completedAtRaw = lead.visit_completed_at || visitAtRaw;
  if (!visitAtRaw) {{
    results.push({{ json: {{ ...lead, action: 'none' }} }});
    continue;
  }}

  const now = Date.now();
  const visitMs = new Date(visitAtRaw).getTime();
  if (Number.isNaN(visitMs)) {{
    results.push({{ json: {{ ...lead, action: 'none' }} }});
    continue;
  }}

  const hoursDiff = (visitMs - now) / 3600000;
  const hoursUntil = hoursDiff > 0 ? hoursDiff : 0;
  const hoursSince = hoursDiff < 0 ? Math.abs(hoursDiff) : 0;

  if (stage === 'site_visit_booked') {{
    if (!lead.reminder_24hr_sent && hoursUntil > 0 && hoursUntil <= 30) {{
      action = 'reminder_24hr';
    }} else if (!lead.reminder_2hr_sent && hoursUntil > 0 && hoursUntil <= 3.5) {{
      action = 'reminder_2hr';
    }} else if (!lead.no_show_message_sent && hoursSince >= 1 && hoursSince <= 8) {{
      action = 'no_show';
    }}
  }} else if (stage === 'site_visit_completed') {{
    const doneMs = new Date(completedAtRaw).getTime();
    const hoursSinceComplete = Number.isNaN(doneMs) ? hoursSince : (now - doneMs) / 3600000;
    if (!lead.post_visit_sent && hoursSinceComplete >= 20 && hoursSinceComplete <= 72) {{
      action = 'post_visit_followup';
    }}
  }}

  results.push({{
    json: {{
      ...lead,
      action,
      hours_until_visit: hoursUntil,
      hours_since_visit: hoursSince,
    }},
  }});
}}

return results;
"""

MARK_SENT_JS = """const row = $('Route By Visit Action').first().json || {};
const visitId = String(row.visit_id || '').trim();
if (!visitId) return [{ json: { skipped: true, reason: 'no_visit_id' } }];
const supabaseUrl = String($env.SUPABASE_URL || '').replace(/\\/$/, '');
const supabaseKey = String($env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY || '');
const patch = %PATCH%;
await this.helpers.httpRequest({
  method: 'PATCH',
  url: supabaseUrl + '/rest/v1/site_visits?id=eq.' + encodeURIComponent(visitId),
  headers: {
    apikey: supabaseKey,
    Authorization: 'Bearer ' + supabaseKey,
    'Content-Type': 'application/json',
    Prefer: 'return=minimal',
  },
  body: patch,
  json: true,
});
return [{ json: { ok: true, visit_id: visitId, patch } }];
"""


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def _ensure_enrich_node(w: dict) -> None:
    if _node_by_name(w, ENRICH_NODE):
        _node_by_name(w, ENRICH_NODE).setdefault("parameters", {})["jsCode"] = ENRICH_JS
        return

    read = _node_by_name(w, READ_LEADS_NODE)
    pos = read.get("position", [0, 1024]) if read else [0, 1024]
    w.setdefault("nodes", []).append({
        "parameters": {"jsCode": ENRICH_JS},
        "id": str(uuid.uuid4()),
        "name": ENRICH_NODE,
        "type": "n8n-nodes-base.code",
        "typeVersion": 2,
        "position": [pos[0] + 112, pos[1]],
    })

    con = w.setdefault("connections", {})
    fetch_targets = con.get(READ_LEADS_NODE, {}).get("main", [[]])[0]
    con[READ_LEADS_NODE] = {"main": [[{"node": ENRICH_NODE, "type": "main", "index": 0}]]}
    con[ENRICH_NODE] = {"main": [fetch_targets]}


def _patch_calc(w: dict) -> None:
    n = _node_by_name(w, CALC_NODE)
    if not n:
        raise SystemExit(f"{CALC_NODE} not found")
    n.setdefault("parameters", {})["jsCode"] = CALC_JS


def _patch_read_leads(w: dict) -> None:
    n = _node_by_name(w, READ_LEADS_NODE)
    if not n:
        return
    p = n.setdefault("parameters", {})
    p["url"] = (
        "={{ $env.SUPABASE_URL }}/rest/v1/leads?select=*"
        "&or=(stage.eq.site_visit_booked,stage.eq.site_visit_completed)"
        "&cold_locked=eq.false&dnd=eq.false&mode=neq.human"
    )


def _ensure_mark_node(w: dict, name: str, patch: dict[str, Any], after_send: str) -> None:
    js = f"// {MARKER}\n" + MARK_SENT_JS.replace("%PATCH%", json.dumps(patch))
    existing = _node_by_name(w, name)
    if existing:
        existing.setdefault("parameters", {})["jsCode"] = js
    else:
        send = _node_by_name(w, after_send)
        pos = send.get("position", [0, 0]) if send else [0, 0]
        w.setdefault("nodes", []).append({
            "parameters": {"jsCode": js},
            "id": str(uuid.uuid4()),
            "name": name,
            "type": "n8n-nodes-base.code",
            "typeVersion": 2,
            "position": [pos[0] + 224, pos[1]],
        })

    con = w.setdefault("connections", {})
    send_out = con.get(after_send, {}).get("main", [[]])[0]
    con[after_send] = {"main": [[{"node": name, "type": "main", "index": 0}]]}
    con[name] = {"main": [send_out]}


def patch_visit_manager(w: dict) -> dict:
    _patch_read_leads(w)
    _ensure_enrich_node(w)
    _patch_calc(w)
    _ensure_mark_node(w, MARK_24H_NODE, {"reminder_24hr_sent": True}, SEND_24H)
    _ensure_mark_node(w, MARK_2H_NODE, {"reminder_2hr_sent": True}, SEND_2H)
    _ensure_mark_node(w, MARK_NO_SHOW_NODE, {"no_show_message_sent": True}, SEND_NO_SHOW)
    _ensure_mark_node(w, MARK_POST_NODE, {"feedback": "vaani_post_sent"}, SEND_POST)
    return w


if __name__ == "__main__":
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    wf = json.loads(path.read_text(encoding="utf-8"))
    patch_visit_manager(wf)
    sys.stdout.write(json.dumps(wf))
