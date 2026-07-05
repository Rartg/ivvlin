#!/usr/bin/env python3
"""Hardening for the Human Mode Timeout Check path."""

from __future__ import annotations

import copy
import json
import sys
from pathlib import Path
from typing import Any

MARKER = "[ivvlyn] human timeout hardening v1"


FETCH_URL = (
    "={{ (function(){ "
    "const base = String($env.SUPABASE_URL || $env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\\/$/, ''); "
    "if (!base) throw new Error('human_timeout_missing_supabase_url'); "
    "const select = 'id,lead_id,name,phone,score,status,stage,mode,follow_up_paused,dnd,cold_locked,assigned_to,takeover_at,handback_at,updated_at,created_at'; "
    "return base + '/rest/v1/leads?mode=eq.human&follow_up_paused=eq.false&takeover_at=not.is.null&select=' + encodeURIComponent(select) + '&order=takeover_at.asc&limit=50'; "
    "})() }}"
)


CALCULATOR_JS = f"""// {MARKER}
const rawItems = $input.all();
const leads = [];
for (const item of rawItems) {{
  const json = item.json;
  if (Array.isArray(json)) {{
    for (const row of json) leads.push(row || {{}});
  }} else if (json && Array.isArray(json.data)) {{
    for (const row of json.data) leads.push(row || {{}});
  }} else if (json && typeof json === 'object') {{
    leads.push(json);
  }}
}}

function bool(v) {{
  return v === true || String(v || '').toLowerCase() === 'true';
}}

function phone(v) {{
  let d = String(v || '').replace(/\\D/g, '');
  if (d.length === 10 && /^[6-9]/.test(d)) d = '91' + d;
  return d;
}}

function validDate(v) {{
  const d = new Date(v);
  return Number.isFinite(d.getTime()) ? d : null;
}}

const now = new Date();
const results = [];
for (const lead of leads) {{
  if (!lead || !lead.id) continue;
  if (String(lead.mode || '').toLowerCase() !== 'human') continue;
  if (bool(lead.follow_up_paused) || bool(lead.dnd) || bool(lead.cold_locked)) continue;
  if (['closed', 'lost'].includes(String(lead.status || '').toLowerCase())) continue;

  const takeoverAt = validDate(lead.takeover_at);
  if (!takeoverAt) continue;
  const hours = (now - takeoverAt) / (1000 * 60 * 60);
  if (hours < 48 || hours >= 54) continue;

  const salesperson = phone(lead.assigned_to || lead.salesperson_phone);
  if (!/^91[6-9]\\d{{9}}$/.test(salesperson)) continue;

  results.push({{ json: {{
    ...lead,
    salesperson_phone: salesperson,
    hours_in_human_mode: Math.floor(hours),
    needs_timeout_alert: true
  }} }});
}}

return results;
"""


NOTIFY_URL = (
    "={{ (function(){ "
    "const key = String($env.INTERAKT_API_KEY || '').trim(); "
    "if (!key) throw new Error('human_timeout_missing_interakt_key'); "
    "return 'https://api.interakt.ai/v1/public/message/'; "
    "})() }}"
)


NOTIFY_HEADERS = {
    "parameters": [
        {
            "name": "Authorization",
            "value": "={{ 'Basic ' + String($env.INTERAKT_API_KEY || '').trim().replace(/[\\r\\n\\t ]+/g, '') }}",
        },
        {"name": "Content-Type", "value": "application/json"},
    ]
}


NOTIFY_BODY = (
    "={{ (function(){ "
    f"/* {MARKER} */ "
    "function localPhone(v){ "
    "let d = String(v || '').replace(/\\D/g, ''); "
    "if (d.length === 10 && /^[6-9]/.test(d)) d = '91' + d; "
    "if (!/^91[6-9]\\d{9}$/.test(d)) throw new Error('human_timeout_missing_sales_phone'); "
    "return d.slice(2); "
    "} "
    "const leadId = String($json.lead_id || '').trim(); "
    "if (!leadId) throw new Error('human_timeout_missing_lead_id'); "
    "if ($json.needs_timeout_alert !== true) throw new Error('human_timeout_not_eligible'); "
    "const to = localPhone($json.salesperson_phone || $json.assigned_to); "
    "const name = String($json.name || 'Unknown').trim(); "
    "const phone = String($json.phone || '').trim(); "
    "const hours = Number($json.hours_in_human_mode || 0); "
    "const score = Number($json.score || 0); "
    "const message = [ "
    "'Human Mode Alert', "
    "'', "
    "'Lead: ' + name, "
    "'Lead ID: ' + leadId, "
    "'Phone: ' + phone, "
    "'Hours in human mode: ' + hours + 'h', "
    "'Score: ' + score, "
    "'', "
    "'This lead has been in human mode for 48+ hours. Return it to AI mode from the dashboard when manual handling is done.' "
    "].join('\\n').slice(0, 4096); "
    "return { countryCode: '+91', phoneNumber: to, type: 'Text', data: { message } }; "
    "})() }}"
)


def find_node(workflow: dict[str, Any], name: str) -> dict[str, Any]:
    for node in workflow.get("nodes", []):
        if node.get("name") == name:
            return node
    raise KeyError(f"missing node {name}")


def patch(workflow: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(workflow)

    fetch = find_node(out, "Fetch Human Mode Leads")
    p = fetch.setdefault("parameters", {})
    p["url"] = FETCH_URL
    p["sendHeaders"] = True
    p["headerParameters"] = {
        "parameters": [
            {
                "name": "apikey",
                "value": "={{ $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY }}",
            },
            {
                "name": "Authorization",
                "value": "=Bearer {{ $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY }}",
            },
        ]
    }
    p.setdefault("options", {})
    fetch["onError"] = "continueRegularOutput"
    fetch["notes"] = ((fetch.get("notes") or "").strip() + f"\n\n{MARKER}").strip()

    calc = find_node(out, "Human Timeout Calculator")
    calc.setdefault("parameters", {})["jsCode"] = CALCULATOR_JS
    calc["notes"] = ((calc.get("notes") or "").strip() + f"\n\n{MARKER}").strip()

    notify = find_node(out, "Notify Salesperson - Human Timeout")
    np = notify.setdefault("parameters", {})
    np["method"] = "POST"
    np["url"] = NOTIFY_URL
    np["sendHeaders"] = True
    np["headerParameters"] = NOTIFY_HEADERS
    np["sendBody"] = True
    np["specifyBody"] = "json"
    np["jsonBody"] = NOTIFY_BODY
    np.setdefault("options", {})
    np["authentication"] = "none"
    notify["onError"] = "continueRegularOutput"
    notify["notes"] = ((notify.get("notes") or "").strip() + f"\n\n{MARKER}").strip()

    return out


def main() -> int:
    if len(sys.argv) != 3:
        print("usage: patch_human_timeout_hardening.py <in.json> <out.json>", file=sys.stderr)
        return 2
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2])
    workflow = json.loads(src.read_text(encoding="utf-8"))
    patched = patch(workflow)
    dst.write_text(json.dumps(patched, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"patched human timeout hardening: {src} -> {dst}")
    print(f"nodes: {len(workflow.get('nodes', []))} -> {len(patched.get('nodes', []))}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
