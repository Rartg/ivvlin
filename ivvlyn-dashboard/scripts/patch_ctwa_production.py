#!/usr/bin/env python3
"""
CTWA live production fixes:
- Bypass welcome email on fresh lead capture (workflow continues without mail)
- Fix hourly Claude - Email Comparison (invalid syntax) + skip when lead has no email
- Enrich Workflow 3 replies with per-project salesperson from Supabase projects
- Never fall back to generic clients.salesperson_phone when project SP exists
"""

from __future__ import annotations

import json
import uuid
from copy import deepcopy

import importlib.util
from pathlib import Path

_sp_path = Path(__file__).resolve().parent / "patch_salesperson_from_supabase.py"
_spec = importlib.util.spec_from_file_location("patch_salesperson_from_supabase", _sp_path)
assert _spec and _spec.loader
_sp_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_sp_mod)
MATCH_PROJECT_JS = _sp_mod.MATCH_PROJECT_JS

MARKER = "[ivvlyn] ctwa production v1"
EMAIL_MARKER = "[ivvlyn] email comparison fix v1"
REPLY_SP_MARKER = "[ivvlyn] enrich reply salesperson v2"

EMAIL_COMPARISON_JSON_BODY = (
    "={{ JSON.stringify((() => {"
    "  const lead = $('Route By Action').item.json || {};"
    "  const email = String(lead.email || '').trim();"
    "  if (!email || !email.includes('@')) {"
    "    return { skip_email_comparison: true, reason: 'no_email' };"
    "  }"
    "  const prompt = `FOLLOW-UP CONTEXT:\\nLead: ${lead.name}\\nInterest: ${lead.bhk_preference || 'property'} in ${lead.location_preference || ''}\\nBudget: ${lead.budget || 'flexible'}\\nFollow-up step: ${lead.follow_up_step}\\nScore: ${lead.new_score}\\n\\nWrite a WhatsApp message comparing 3 properties. Include property details, unique positive highlights per project, and EMI estimates. Do NOT mention cons, downsides, or negatives. Return ONLY the WhatsApp message text.`;"
    "  return {"
    "    model: 'claude-haiku-4-5-20251001',"
    "    max_tokens: 600,"
    "    system: String(lead.system_prompt || ''),"
    "    messages: [{ role: 'user', content: prompt }],"
    "  };"
    "})()) }}"
)

SKIP_EMAIL_COMPARISON_JS = f"""// {EMAIL_MARKER}
const lead = $('Route By Action').first().json || {{}};
const email = String(lead.email || '').trim();
const ok = !!email && email.includes('@');
return [{{ json: {{ ...lead, email_comparison_ok: ok }} }}];
"""

ENRICH_REPLY_SP_JS = f"""// {REPLY_SP_MARKER}
{MATCH_PROJECT_JS}
function cleanUrl(u) {{
  return String(u || '').replace(/[\\r\\n\\t]+/g, '').trim();
}}
function cleanPhone(v) {{
  const d = String(v || '').replace(/\\D/g, '');
  if (!d) return '';
  if (d.length === 10) return '91' + d;
  return d;
}}
async function fetchThreadHay(lead) {{
  const supabaseUrl = String($env.SUPABASE_URL || '').replace(/\\/$/, '');
  const key = String($env.SUPABASE_SERVICE_KEY || '');
  if (!supabaseUrl || !key) return '';
  const idKey = String(lead.id || '').trim();
  const textKey = String(lead.lead_id || '').trim();
  const keys = [...new Set([idKey, textKey].filter(Boolean))];
  if (!keys.length) return '';
  const hdr = {{ apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json' }};
  const parts = [];
  for (const k of keys) {{
    try {{
      const rows = await this.helpers.httpRequest({{
        method: 'GET',
        url: supabaseUrl + '/rest/v1/messages?lead_id=eq.' + encodeURIComponent(k) + '&select=message_body,direction,created_at&order=created_at.asc&limit=80',
        headers: hdr,
        json: true,
      }});
      for (const row of (Array.isArray(rows) ? rows : [])) {{
        const text = String(row.message_body || '').trim();
        if (text) parts.push(text);
      }}
    }} catch (e) {{}}
  }}
  return parts.join(' ');
}}
const lead = $('Rule-Based Scoring Engine').first().json || {{}};
const clientId = String(lead.client_id || $env.SSP_CLIENT_ID || '').trim();
let list = [];
if (clientId) {{
  try {{
    const rows = await this.helpers.httpRequest({{
      method: 'GET',
      url: String($env.SUPABASE_URL || '').replace(/\\/$/, '') + '/rest/v1/projects?client_id=eq.' + encodeURIComponent(clientId) + '&is_active=eq.true&select=*',
      headers: {{
        apikey: String($env.SUPABASE_SERVICE_KEY || ''),
        Authorization: 'Bearer ' + String($env.SUPABASE_SERVICE_KEY || ''),
      }},
      json: true,
    }});
    list = Array.isArray(rows) ? rows : [];
  }} catch (e) {{ list = []; }}
}}
const threadHay = await fetchThreadHay.call(this, lead);
const leadForMatch = {{
  ...lead,
  message: lead.message || lead.message_body || '',
  thread_hay: threadHay,
}};
const matched = matchProject(list, leadForMatch);
const spName = String(matched?.salesperson_name || '').trim();
const spPhone = cleanPhone(matched?.salesperson_phone || '');
const projName = String(
  matched?.display_name || matched?.name || safeField(lead.primary_project_name) || safeField(lead.property_interest) || safeField(lead.ad_project) || ''
).trim();
return [{{ json: {{
  ...lead,
  primary_project_name: projName,
  primary_brochure_url: cleanUrl(lead.primary_brochure_url || matched?.brochure_url || ''),
  primary_video_url: cleanUrl(lead.primary_video_url || matched?.video_url || ''),
  primary_map_link: cleanUrl(lead.primary_map_link || matched?.map_link || ''),
  primary_location_text: String(lead.primary_location_text || matched?.location_text || '').trim(),
  primary_salesperson_name: spName,
  primary_salesperson_phone: spPhone,
  salesperson_phone: spPhone,
  assigned_to: spName || lead.assigned_to || '',
}} }}];
"""


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def _ensure_code_node(w: dict, name: str, js: str, position: list[int]) -> None:
    n = _node_by_name(w, name)
    if n:
        n.setdefault("parameters", {})["jsCode"] = js
        return
    w.setdefault("nodes", []).append(
        {
            "parameters": {"jsCode": js},
            "id": str(uuid.uuid4()),
            "name": name,
            "type": "n8n-nodes-base.code",
            "typeVersion": 2,
            "position": position,
        }
    )


def patch_bypass_welcome_email(w: dict) -> None:
    """Fresh lead path: skip welcome email chain; mail failures must not block WhatsApp."""
    con = w.setdefault("connections", {})
    swa = con.setdefault("Send WhatsApp to Lead", {}).setdefault("main", [[]])[0]
    swa[:] = [
        e
        for e in swa
        if isinstance(e, dict)
        and e.get("node")
        not in (
            "Claude - Generate Welcome Email",
            "Parse Welcome Email",
            "Send Welcome Email",
        )
    ]
    for name in (
        "Claude - Generate Welcome Email",
        "Parse Welcome Email",
        "Send Welcome Email",
        "Send Email - Comparison",
        "Claude - Email Comparison",
        "Parse Email Content",
    ):
        n = _node_by_name(w, name)
        if n:
            n["disabled"] = name in (
                "Claude - Generate Welcome Email",
                "Parse Welcome Email",
                "Send Welcome Email",
            )
            n["onError"] = "continueRegularOutput"
            if name == "Send Welcome Email" and n.get("type") == "n8n-nodes-base.gmail":
                n["disabled"] = True


def patch_email_comparison(w: dict) -> None:
    """Fix invalid syntax on hourly email_comparison step."""
    scoring = _node_by_name(w, "Rule-Based Scoring Engine")
    pos = (scoring.get("position") if scoring else None) or [0, 4336]
    _ensure_code_node(w, "Gate Email Comparison", SKIP_EMAIL_COMPARISON_JS, [pos[0] - 200, pos[1] + 400])

    claude = _node_by_name(w, "Claude - Email Comparison")
    if claude:
        p = claude.setdefault("parameters", {})
        p["method"] = "POST"
        p["url"] = "https://api.anthropic.com/v1/messages"
        p["authentication"] = "none"
        p["sendBody"] = True
        p["specifyBody"] = "json"
        p["jsonBody"] = EMAIL_COMPARISON_JSON_BODY
        p.pop("bodyParameters", None)
        p["onError"] = "continueRegularOutput"
        hdrs = p.setdefault("headerParameters", {}).setdefault("parameters", [])
        if not any(h.get("name") == "x-api-key" for h in hdrs if isinstance(h, dict)):
            hdrs.extend(
                [
                    {"name": "x-api-key", "value": "={{ $env.ANTHROPIC_API_KEY }}"},
                    {"name": "anthropic-version", "value": "2023-06-01"},
                    {"name": "content-type", "value": "application/json"},
                ]
            )

    gate_if = _node_by_name(w, "Email Comparison OK?")
    if not gate_if:
        w.setdefault("nodes", []).append(
            {
                "parameters": {
                    "conditions": {
                        "options": {"caseSensitive": False, "typeValidation": "loose", "version": 1},
                        "conditions": [
                            {
                                "id": str(uuid.uuid4()),
                                "leftValue": "={{ $json.email_comparison_ok }}",
                                "operator": {"type": "boolean", "operation": "true"},
                            }
                        ],
                        "combinator": "and",
                    },
                    "options": {},
                },
                "id": str(uuid.uuid4()),
                "name": "Email Comparison OK?",
                "type": "n8n-nodes-base.if",
                "typeVersion": 2.3,
                "position": [pos[0] - 80, pos[1] + 400],
            }
        )

    con = w.setdefault("connections", {})
    route = con.get("Route By Action", {}).get("main", [])
    email_branch_idx = None
    for i, branch in enumerate(route):
        for e in branch or []:
            if e.get("node") == "Claude - Email Comparison":
                email_branch_idx = i
                break
    if email_branch_idx is not None:
        route[email_branch_idx] = [{"node": "Gate Email Comparison", "type": "main", "index": 0}]
        con["Route By Action"] = {"main": route}

    con["Gate Email Comparison"] = {
        "main": [[{"node": "Email Comparison OK?", "type": "main", "index": 0}]]
    }
    con["Email Comparison OK?"] = {
        "main": [
            [{"node": "Claude - Email Comparison", "type": "main", "index": 0}],
            [{"node": "Update Lead - Email", "type": "main", "index": 0}],
        ]
    }


def patch_reply_salesperson_enrich(w: dict) -> None:
    """Workflow 3: resolve project salesperson before Claude reply."""
    scoring = _node_by_name(w, "Rule-Based Scoring Engine")
    fmt = _node_by_name(w, "Format Thread for Claude")
    if not scoring or not fmt:
        return
    sx, sy = scoring.get("position") or [0, 0]
    fx, fy = fmt.get("position") or [sx + 200, sy]
    _ensure_code_node(w, "Enrich Reply Salesperson", ENRICH_REPLY_SP_JS, [fx - 100, fy])

    js = (fmt.get("parameters") or {}).get("jsCode", "")
    if REPLY_SP_MARKER not in js:
        js = js.replace(
            "const lead = $('Rule-Based Scoring Engine').first().json;",
            "const lead = $('Enrich Reply Salesperson').first().json;",
            1,
        )
        fmt.setdefault("parameters", {})["jsCode"] = js

    con = w.setdefault("connections", {})
    con["Rule-Based Scoring Engine"] = {
        "main": [[{"node": "Enrich Reply Salesperson", "type": "main", "index": 0}]]
    }
    con["Enrich Reply Salesperson"] = {
        "main": [[{"node": "Format Thread for Claude", "type": "main", "index": 0}]]
    }


def patch_no_client_salesperson_fallback(w: dict) -> None:
    """Project specialist only — do not use generic clients.salesperson_phone."""
    n = _node_by_name(w, "Enrich Lead Brochure URL")
    if not n:
        return
    js = (n.get("parameters") or {}).get("jsCode", "")
    if "NEVER_CLIENT_SP_FALLBACK" in js:
        return
    js = js.replace(
        "const spName = String(matched?.salesperson_name || clientName || lead.assigned_to || '').trim();",
        "const spName = String(matched?.salesperson_name || lead.assigned_to || '').trim(); // NEVER_CLIENT_SP_FALLBACK",
        1,
    )
    js = js.replace(
        "const spPhone = cleanPhone(matched?.salesperson_phone || clientPhone || lead.salesperson_phone || '');",
        "const spPhone = cleanPhone(matched?.salesperson_phone || lead.salesperson_phone || ''); // NEVER_CLIENT_SP_FALLBACK",
        1,
    )
    n["parameters"]["jsCode"] = js


def patch_ctwa_production(w: dict) -> dict:
    w = deepcopy(w)
    patch_bypass_welcome_email(w)
    patch_email_comparison(w)
    patch_reply_salesperson_enrich(w)
    patch_no_client_salesperson_fallback(w)
    return w


def main() -> None:
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    w = patch_ctwa_production(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
