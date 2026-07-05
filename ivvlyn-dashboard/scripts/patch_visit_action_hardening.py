#!/usr/bin/env python3
"""Hardening for Workflow 4 manual visit actions: complete / no-show / reschedule."""

from __future__ import annotations

import json
import re
import sys
from copy import deepcopy
from pathlib import Path
from typing import Any

MARKER = "[ivvlyn] visit action hardening v1"


def _node_by_name(workflow: dict[str, Any], name: str) -> dict[str, Any]:
    matches = [n for n in workflow.get("nodes", []) if n.get("name") == name]
    if not matches:
        raise SystemExit(f"missing node: {name}")
    if len(matches) > 1:
        raise SystemExit(f"duplicate node name: {name}")
    return matches[0]


def _as_code_node(node: dict[str, Any], js_code: str) -> None:
    node["type"] = "n8n-nodes-base.code"
    node["typeVersion"] = 2
    node["parameters"] = {"jsCode": js_code}
    node["onError"] = "continueRegularOutput"


def _supabase_visit_action_code(action: str) -> str:
    if action not in {"complete", "reschedule"}:
        raise ValueError(action)
    if action == "complete":
        visit_patch = "{ status: 'completed', completed_at: nowIso, updated_at: nowIso }"
        lead_patch = "{ stage: 'site_visit_completed', last_contact_at: nowIso }"
        status_note = "completed"
    else:
        visit_patch = "{ status: 'reschedule_requested', rescheduled_at: nowIso, updated_at: nowIso }"
        lead_patch = "{ stage: 'site_visit_booked', last_contact_at: nowIso }"
        status_note = "reschedule_requested"

    return f"""// {MARKER}
const ev = $input.first().json || {{}};
const sp = String(ev.salesperson_phone_raw || ev.salesperson_phone || '').replace(/\\D/g, '');
const supabaseUrl = String($env.SUPABASE_URL || '').replace(/\\/$/, '');
const supabaseKey = String($env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
if (!supabaseUrl || !supabaseKey) throw new Error('visit_action_missing_supabase');
if (!sp) return [{{ json: {{ skipped: true, reason: 'missing_salesperson_phone', action: '{action}' }} }}];

const headers = {{
  apikey: supabaseKey,
  Authorization: 'Bearer ' + supabaseKey,
  'Content-Type': 'application/json',
}};
const statuses = 'confirmed,scheduled,booked,reschedule_requested';
const visits = await this.helpers.httpRequest({{
  method: 'GET',
  url: supabaseUrl + '/rest/v1/site_visits?salesperson_phone=eq.' + encodeURIComponent(sp) + '&status=in.(' + statuses + ')&order=scheduled_at.desc&limit=1&select=id,lead_id,status,scheduled_at',
  headers,
  json: true,
}});
const visit = Array.isArray(visits) ? visits[0] : visits;
if (!visit || !visit.id) return [{{ json: {{ skipped: true, reason: 'no_active_visit', action: '{action}' }} }}];
const nowIso = new Date().toISOString();
const visitPatch = {visit_patch};
await this.helpers.httpRequest({{
  method: 'PATCH',
  url: supabaseUrl + '/rest/v1/site_visits?id=eq.' + encodeURIComponent(visit.id),
  headers,
  body: visitPatch,
  json: true,
}});
const leadId = String(visit.lead_id || '').trim();
if (leadId) {{
  await this.helpers.httpRequest({{
    method: 'PATCH',
    url: supabaseUrl + '/rest/v1/leads?lead_id=eq.' + encodeURIComponent(leadId),
    headers,
    body: {lead_patch},
    json: true,
  }});
}}
return [{{ json: {{ ok: true, action: '{action}', visit_status: '{status_note}', visit_id: visit.id, lead_id: leadId }} }}];
"""


NO_SHOW_CODE = f"""// {MARKER}
const ev = $input.first().json || {{}};
const sp = String(ev.salesperson_phone_raw || ev.salesperson_phone || '').replace(/\\D/g, '');
const supabaseUrl = String($env.SUPABASE_URL || '').replace(/\\/$/, '');
const supabaseKey = String($env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
if (!supabaseUrl || !supabaseKey) throw new Error('visit_action_missing_supabase');
if (!sp) return [{{ json: {{ skipped: true, reason: 'missing_salesperson_phone', action: 'no_show' }} }}];

const headers = {{
  apikey: supabaseKey,
  Authorization: 'Bearer ' + supabaseKey,
  'Content-Type': 'application/json',
}};
const statuses = 'confirmed,scheduled,booked,no_show,reschedule_requested';
const visits = await this.helpers.httpRequest({{
  method: 'GET',
  url: supabaseUrl + '/rest/v1/site_visits?salesperson_phone=eq.' + encodeURIComponent(sp) + '&status=in.(' + statuses + ')&order=scheduled_at.desc&limit=1&select=id,lead_id,status,scheduled_at,no_show_message_sent',
  headers,
  json: true,
}});
const visit = Array.isArray(visits) ? visits[0] : visits;
if (!visit || !visit.id) return [{{ json: {{ skipped: true, reason: 'no_active_visit', action: 'no_show' }} }}];
return [{{ json: {{ ...ev, action: 'no_show', visit_id: visit.id, lead_id: visit.lead_id || '', send_message: true }} }}];
"""


TRIGGER_NO_SHOW_CODE = f"""// {MARKER}
const ev = $input.first().json || {{}};
const base = String($env.N8N_WEBHOOK_BASE || $env.N8N_BASE_URL || 'https://n8n.ivvlin.com').replace(/\\/$/, '');
const visitId = String(ev.visit_id || '').trim();
if (!visitId) return [{{ json: {{ skipped: true, reason: 'missing_visit_id' }} }}];
const out = await this.helpers.httpRequest({{
  method: 'POST',
  url: base + '/webhook/visit-action',
  headers: {{ 'Content-Type': 'application/json' }},
  body: {{
    action: 'no_show',
    visit_id: visitId,
    lead_id: String(ev.lead_id || ''),
    send_message: true,
  }},
  json: true,
}});
return [{{ json: {{ ...out, visit_id: visitId, lead_id: String(ev.lead_id || '') }} }}];
"""


def _patch_process_visit_action(workflow: dict[str, Any]) -> None:
    node = _node_by_name(workflow, "Process Visit Action")
    code = node.setdefault("parameters", {}).get("jsCode")
    if not isinstance(code, str):
        raise SystemExit("Process Visit Action missing jsCode")
    code = re.sub(r"\$\$(\d)", r"$\1", code)
    code = code.replace(
        "status=in.(confirmed,scheduled)&order=scheduled_at.desc&limit=1&select=*",
        "status=in.(confirmed,scheduled,booked,no_show,reschedule_requested)&order=scheduled_at.desc&limit=1&select=*",
    )
    if "stripLeakedReplacementPlaceholders" not in code:
        code = code.replace(
            "async function claudeText(userPrompt) {",
            "function stripLeakedReplacementPlaceholders(text) {\n"
            "  return String(text || '')\n"
            "    .replace(/(^|\\n)[ \\t]*\\$\\d+[ \\t]*(?=\\n|$)/g, '$1')\n"
            "    .replace(/(^|[\\s)\\]}.,!?])\\$\\d+(?=$|[\\s.,!?])/g, '$1')\n"
            "    .replace(/^\\s*\\$\\d+\\s+/, '')\n"
            "    .replace(/\\s+\\$\\d+\\s*$/, '')\n"
            "    .replace(/\\n{3,}/g, '\\n\\n')\n"
            "    .trim();\n"
            "}\n\nasync function claudeText(userPrompt) {",
            1,
        )
    code = code.replace(
        "return polishVaaniMessage(text, lead.name);",
        "return stripLeakedReplacementPlaceholders(polishVaaniMessage(text, lead.name));",
    )
    if MARKER not in code:
        code = code.replace("// [ivvlyn] visit followup v1", f"// [ivvlyn] visit followup v1\n// {MARKER}", 1)
    node["parameters"]["jsCode"] = code
    node["onError"] = "continueRegularOutput"


def patch_visit_action_hardening(workflow: dict[str, Any]) -> dict[str, Any]:
    patched = deepcopy(workflow)
    _patch_process_visit_action(patched)
    _as_code_node(_node_by_name(patched, "Mark Visit Complete"), _supabase_visit_action_code("complete"))
    _as_code_node(_node_by_name(patched, "Mark Visit No Show"), NO_SHOW_CODE)
    _as_code_node(_node_by_name(patched, "Mark Visit Rescheduled"), _supabase_visit_action_code("reschedule"))
    _as_code_node(_node_by_name(patched, "Trigger No Show Message"), TRIGGER_NO_SHOW_CODE)
    return patched


def main() -> None:
    if len(sys.argv) not in (2, 3):
        raise SystemExit("usage: patch_visit_action_hardening.py <input.json> [output.json]")
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2]) if len(sys.argv) == 3 else None
    workflow = json.loads(src.read_text(encoding="utf-8"))
    patched = patch_visit_action_hardening(workflow)
    payload = json.dumps(patched, indent=2, ensure_ascii=False)
    if dst:
        dst.write_text(payload + "\n", encoding="utf-8")
    else:
        sys.stdout.write(payload)


if __name__ == "__main__":
    main()
