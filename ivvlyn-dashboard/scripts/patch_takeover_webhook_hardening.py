#!/usr/bin/env python3
"""Hardening for the Takeover Webhook path."""

from __future__ import annotations

import copy
import json
import sys
from pathlib import Path
from typing import Any

MARKER = "[ivvlyn] takeover webhook hardening v1"


PARSE_COMMAND_JS = f"""// {MARKER}
const input = $input.first().json || {{}};
const b = input.body || input;
const raw = String(
  b.message ?? b.Body ?? b.text ?? b.body ?? b.command ?? ''
).trim();
const normalized = raw.replace(/\\s+/g, ' ').trim();
const upper = normalized.toUpperCase();
const rawPhone = String(
  b.mobile ?? b.from ?? b.From ?? b.phone ?? b.salesperson_phone ?? ''
).trim();

function cleanPhone(v) {{
  let d = String(v || '').replace(/\\D/g, '');
  if (d.length === 10 && /^[6-9]/.test(d)) d = '91' + d;
  return d;
}}

let command = 'unknown';
let leadId = '';

const take = upper.match(/^(TAKE|TAKEOVER)\\s+(.+)$/);
const ai = upper.match(/^(AI|HANDBACK|HAND BACK)\\s+(.+)$/);
if (take) {{
  command = 'takeover';
  leadId = take[2].trim().split(/\\s+/)[0];
}} else if (ai) {{
  command = 'handback';
  leadId = ai[2].trim().split(/\\s+/)[0];
}}

return [{{ json: {{
  command,
  lead_id: leadId,
  salesperson_phone: cleanPhone(rawPhone),
  raw_message: normalized
}} }}];
"""


def supabase_url_expr() -> str:
    return (
        "={{ (function(){ "
        "const base = String($env.SUPABASE_URL || $env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\\/$/, ''); "
        "const leadId = String($json.lead_id || '').trim(); "
        "if (!base) throw new Error('takeover_missing_supabase_url'); "
        "if (!leadId) throw new Error('takeover_missing_lead_id'); "
        "return base + '/rest/v1/leads?lead_id=eq.' + encodeURIComponent(leadId); "
        "})() }}"
    )


def supabase_headers() -> dict[str, Any]:
    return {
        "parameters": [
            {
                "name": "apikey",
                "value": "={{ $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY }}",
            },
            {
                "name": "Authorization",
                "value": "=Bearer {{ $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY }}",
            },
            {"name": "Content-Type", "value": "application/json"},
            {"name": "Prefer", "value": "return=representation"},
        ]
    }


def interakt_url_expr() -> str:
    return (
        "={{ (function(){ "
        "const key = String($env.INTERAKT_API_KEY || '').trim(); "
        "if (!key) throw new Error('takeover_notify_missing_interakt_key'); "
        "return 'https://api.interakt.ai/v1/public/message/'; "
        "})() }}"
    )


def interakt_headers() -> dict[str, Any]:
    return {
        "parameters": [
            {
                "name": "Authorization",
                "value": "={{ 'Basic ' + String($env.INTERAKT_API_KEY || '').trim().replace(/[\\r\\n\\t ]+/g, '') }}",
            },
            {"name": "Content-Type", "value": "application/json"},
        ]
    }


def confirm_body_expr(kind: str) -> str:
    if kind == "takeover":
        message_expr = (
            "'TAKEOVER CONFIRMED\\nName: ' + name + "
            "'\\nLead: ' + leadId + "
            "'\\nAI paused. Reply AI ' + leadId + ' to hand back.'"
        )
        required_mode = "human"
    else:
        message_expr = (
            "'AI MODE RESTORED\\nName: ' + name + "
            "'\\nLead: ' + leadId + "
            "'\\nVaani will handle this lead again.'"
        )
        required_mode = "ai"

    return (
        "={{ (function(){ "
        f"/* {MARKER} */ "
        "function rowOf(v){ return Array.isArray(v) ? (v[0] || {}) : (v && typeof v === 'object' ? v : {}); } "
        "function phoneLocal(v){ "
        "let d = String(v || '').replace(/\\D/g, ''); "
        "if (d.length === 10 && /^[6-9]/.test(d)) d = '91' + d; "
        "if (d.startsWith('91') && d.length > 10) d = d.slice(2); "
        "if (!/^\\d{10}$/.test(d)) throw new Error('takeover_notify_missing_sales_phone'); "
        "return d; "
        "} "
        "const row = rowOf($json); "
        "const leadId = String(row.lead_id || '').trim(); "
        "if (!leadId) throw new Error('takeover_lead_not_found'); "
        f"if (String(row.mode || '').toLowerCase() !== '{required_mode}') throw new Error('takeover_mode_update_not_confirmed'); "
        "const name = String(row.name || 'Lead').trim(); "
        "const to = phoneLocal(row.assigned_to || row.salesperson_phone); "
        f"const message = ({message_expr}).slice(0, 4096); "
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

    parse = find_node(out, "Parse Command")
    parse.setdefault("parameters", {})["jsCode"] = PARSE_COMMAND_JS
    parse["notes"] = ((parse.get("notes") or "").strip() + f"\n\n{MARKER}").strip()

    for name, body in (
        (
            "Set Human Mode",
            "={{ (function(){ return {mode: 'human', assigned_to: $json.salesperson_phone, takeover_at: $now.toISO()}; })() }}",
        ),
        (
            "Set AI Mode",
            "={{ (function(){ return {mode: 'ai', handback_at: $now.toISO()}; })() }}",
        ),
    ):
        node = find_node(out, name)
        params = node.setdefault("parameters", {})
        params["method"] = "PATCH"
        params["url"] = supabase_url_expr()
        params["sendHeaders"] = True
        params["headerParameters"] = supabase_headers()
        params["sendBody"] = True
        params["specifyBody"] = "json"
        params["jsonBody"] = body
        params.setdefault("options", {})
        node["onError"] = "continueRegularOutput"
        node["notes"] = ((node.get("notes") or "").strip() + f"\n\n{MARKER}").strip()

    for name, kind in (
        ("Confirm Takeover", "takeover"),
        ("Confirm Handback", "handback"),
    ):
        node = find_node(out, name)
        params = node.setdefault("parameters", {})
        params["method"] = "POST"
        params["url"] = interakt_url_expr()
        params["sendHeaders"] = True
        params["headerParameters"] = interakt_headers()
        params["sendBody"] = True
        params["specifyBody"] = "json"
        params["jsonBody"] = confirm_body_expr(kind)
        params.setdefault("options", {})
        params["authentication"] = "none"
        node["onError"] = "continueRegularOutput"
        node["notes"] = ((node.get("notes") or "").strip() + f"\n\n{MARKER}").strip()

    return out


def main() -> int:
    if len(sys.argv) != 3:
        print("usage: patch_takeover_webhook_hardening.py <in.json> <out.json>", file=sys.stderr)
        return 2
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2])
    workflow = json.loads(src.read_text(encoding="utf-8"))
    patched = patch(workflow)
    dst.write_text(json.dumps(patched, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"patched takeover webhook hardening: {src} -> {dst}")
    print(f"nodes: {len(workflow.get('nodes', []))} -> {len(patched.get('nodes', []))}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
