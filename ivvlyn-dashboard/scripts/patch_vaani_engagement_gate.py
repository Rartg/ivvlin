#!/usr/bin/env python3
"""
Cutover gate: CTWA allowlist (8 project prefills + Hi/Hii openers) + Meta forms create Vaani leads.
Legacy / unknown phones → silent (no Workflow 1 welcome, no Workflow 3 Claude).

Env: SSP_CTWA_PREFILL_JSON — optional override array [{\"project\",\"slug\",\"prefill\"}, ...]
"""

from __future__ import annotations

import json
import re
import uuid
from copy import deepcopy
from pathlib import Path

MARKER = "[ivvlyn] vaani engagement gate v2 all-inbound"
CTWA_STRICT_MARKER = "ctwa_strict_v2"
_CFG_PATH = Path(__file__).resolve().parent / "ctwa-prefill-config.json"
DEFAULT_PREFILLS_JSON = _CFG_PATH.read_text(encoding="utf-8").strip()

CTWA_MATCH_HELPERS = """
function hashSlugsFromMsg(nt) {
  const out = [];
  const re = /#([a-z0-9][a-z0-9 _-]*)/gi;
  let m;
  while ((m = re.exec(nt))) {
    out.push(String(m[1]).toLowerCase().replace(/[^a-z0-9]/g, ''));
  }
  return out;
}
function ctwaSlugHit(nt, slug) {
  if (!slug) return false;
  const s = String(slug).toLowerCase();
  if (nt.includes('#' + s) || nt.endsWith(s)) return true;
  const norm = s.replace(/[^a-z0-9]/g, '');
  return hashSlugsFromMsg(nt).includes(norm);
}
"""

_ROUTER_HELPERS_ESC = CTWA_MATCH_HELPERS.replace("{", "{{").replace("}", "}}")

ROUTER_JS = rf"""// {MARKER}
const norm = $input.first().json;
const hasLead = !!norm.hasLead;
const lead = norm.leadRow || {{}};

function getEv() {{
  try {{
    const j = $('Parse Interakt Inbound').first().json;
    if (j && !j.skip && j.messaging_provider === 'interakt') return j;
  }} catch (e) {{}}
  try {{ return $('Identify Event').first().json; }} catch (e2) {{}}
  return {{}};
}}
const ev = getEv();
const text = String(ev.text || ev.message_body || '').trim();

function normMsg(s) {{
  return String(s || '')
    .toLowerCase()
    .replace(/\\bhii+\\b/g, 'hi')
    .replace(/\\s+/g, ' ')
    .trim()
    .replace(/[.!?,]+$/g, '');
}}
{_ROUTER_HELPERS_ESC}

let cfg = {DEFAULT_PREFILLS_JSON};
try {{
  const raw = String($env.SSP_CTWA_PREFILL_JSON || '').trim();
  if (raw) cfg = JSON.parse(raw);
}} catch (e) {{}}

const templates = (Array.isArray(cfg) ? cfg : []).map((p) => {{
  const project = String(p.project || p || '').trim();
  const slug = String(p.slug || '').trim();
  const prefill = String(p.prefill || '').trim();
  const line = prefill || ('Interested in ' + project + ', send me details #' + slug);
  return {{ project, slug, template: normMsg(line) }};
}});

let ctwaMatch = null;
const nt = normMsg(text);
for (const t of templates) {{
  if (!t.project) continue;
  if (nt === t.template) {{ ctwaMatch = t; break; }}
  if (ctwaSlugHit(nt, t.slug)) {{ ctwaMatch = t; break; }}
  if (nt.includes('interested in') && nt.includes(normMsg(t.project))) {{ ctwaMatch = t; break; }}
}}
if (!ctwaMatch && /^(hi|hello|hey|namaste)\\b/.test(nt) && nt.length <= 80) {{
  for (const t of templates) {{
    if (t.project && nt.includes(normMsg(t.project))) {{ ctwaMatch = t; break; }}
    if (t.slug && (nt.includes(t.slug) || ctwaSlugHit(nt, t.slug))) {{ ctwaMatch = t; break; }}
  }}
}}

const src = String(ev.source || lead.primary_source || '').toLowerCase();
const isMetaForm = src.includes('meta_lead_form');
const vaaniManaged = lead.vaani_managed === true || String(lead.vaani_managed).toLowerCase() === 'true';
const isInterakt = ev.messaging_provider === 'interakt' || (ev.extra && ev.extra.messaging_provider === 'interakt');
let manageAll = false;
try {{
  manageAll = String($env.SSP_VAANI_MANAGE_ALL_INBOUND || '').trim() === '1';
}} catch (e) {{}}

let vaani_route = 'silent';
let vaani_gate_reason = 'not_vaani_cohort';

if (manageAll && isInterakt) {{
  if (hasLead) {{
    vaani_route = 'incoming_reply';
    vaani_gate_reason = vaaniManaged ? 'vaani_all_inbound_existing' : 'vaani_all_inbound_legacy_reopen';
  }} else {{
    vaani_route = 'lead_capture';
    vaani_gate_reason = ctwaMatch ? 'ctwa_allowlist' : 'vaani_all_inbound_new';
  }}
}} else if (ctwaMatch) {{
  if (hasLead && vaaniManaged) {{
    vaani_route = 'incoming_reply';
    vaani_gate_reason = 'ctwa_reengagement_reply';
  }} else {{
    vaani_route = 'lead_capture';
    vaani_gate_reason = hasLead ? 'ctwa_welcome_resend' : 'ctwa_allowlist';
  }}
}} else if (hasLead && vaaniManaged) {{
  vaani_route = 'incoming_reply';
  vaani_gate_reason = 'existing_vaani_lead';
}} else if (!hasLead && isMetaForm) {{
  vaani_route = 'lead_capture';
  vaani_gate_reason = 'meta_form_new';
}} else if (!hasLead) {{
  vaani_route = 'silent';
  vaani_gate_reason = 'unknown_phone_not_ctwa';
}} else if (hasLead && !vaaniManaged) {{
  vaani_route = 'silent';
  vaani_gate_reason = 'legacy_lead_in_db';
}}

return [{{
  json: {{
    ...norm,
    channel: ev.channel || 'whatsapp',
    sid: ev.sid || norm.sid,
    text,
    source: ctwaMatch ? 'ctwa_whatsapp' : (ev.source || 'whatsapp_inbound'),
    ad_project: ctwaMatch ? ctwaMatch.project : (ev.ad_project || ''),
    ctwa_matched: !!ctwaMatch,
    ctwa_project_slug: ctwaMatch ? ctwaMatch.slug : '',
    primary_project_name: ctwaMatch ? ctwaMatch.project : (ev.ad_project || ev.primary_project_name || ''),
    messaging_provider: ev.messaging_provider || '',
    extra: ev.extra || {{}},
    vaani_route,
    vaani_gate_reason,
    vaani_managed: vaaniManaged,
  }},
}}];
"""

LOG_LEGACY_JS = rf"""// {MARKER}
const row = $input.first().json;
return [{{
  json: {{
    ...row,
    legacy_logged: true,
    reason: row.vaani_gate_reason || 'silent',
  }},
}}];
"""

WF3_GATE_JS = rf"""// {MARKER}
const raw = $('Read Leads - Reply Detection').first().json;
const lead = Array.isArray(raw) ? (raw[0] || {{}}) : (raw || {{}});
const managed = lead.vaani_managed === true || String(lead.vaani_managed).toLowerCase() === 'true';
let manageAll = false;
try {{
  manageAll = String($env.SSP_VAANI_MANAGE_ALL_INBOUND || '').trim() === '1';
}} catch (e) {{}}
return [{{ json: {{ ...lead, vaani_managed_ok: managed || manageAll }} }}];
"""


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def _set_js(w: dict, name: str, js: str) -> None:
    n = _node_by_name(w, name)
    if n:
        n.setdefault("parameters", {})["jsCode"] = js


def _ensure_code_node(w: dict, name: str, js: str, position: list[int]) -> None:
    if _node_by_name(w, name):
        _set_js(w, name, js)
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


def _ensure_if_equals(w: dict, name: str, left: str, right: str, position: list[int]) -> None:
    if _node_by_name(w, name):
        return
    w.setdefault("nodes", []).append(
        {
            "parameters": {
                "conditions": {
                    "options": {
                        "caseSensitive": True,
                        "leftValue": "",
                        "typeValidation": "loose",
                        "version": 1,
                    },
                    "conditions": [
                        {
                            "id": str(uuid.uuid4()),
                            "leftValue": left,
                            "rightValue": right,
                            "operator": {"type": "string", "operation": "equals"},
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
    )


def _ensure_if_boolean(w: dict, name: str, left: str, position: list[int]) -> None:
    if _node_by_name(w, name):
        return
    w.setdefault("nodes", []).append(
        {
            "parameters": {
                "conditions": {
                    "options": {
                        "caseSensitive": True,
                        "leftValue": "",
                        "typeValidation": "loose",
                        "version": 1,
                    },
                    "conditions": [
                        {
                            "id": str(uuid.uuid4()),
                            "leftValue": left,
                            "rightValue": True,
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
    )


def _ensure_noop(w: dict, name: str, position: list[int]) -> None:
    if _node_by_name(w, name):
        return
    w.setdefault("nodes", []).append(
        {
            "parameters": {},
            "id": str(uuid.uuid4()),
            "name": name,
            "type": "n8n-nodes-base.noOp",
            "typeVersion": 1,
            "position": position,
        }
    )


def _patch_persist_vaani_managed(w: dict) -> None:
    n = _node_by_name(w, "Persist Lead - Supabase")
    if not n:
        return
    jb = (n.get("parameters") or {}).get("jsonBody")
    if not isinstance(jb, str) or "vaani_managed" in jb:
        return
    needle = "  follow_up_paused: false,\n"
    if needle in jb:
        n["parameters"]["jsonBody"] = jb.replace(
            needle,
            "  follow_up_paused: false,\n  vaani_managed: true,\n",
            1,
        )


def _patch_wf0_routing(w: dict) -> None:
    _ensure_code_node(w, "Vaani Engagement Router", ROUTER_JS, [800, 6832])
    _ensure_if_equals(w, "Route Lead Capture?", "={{ $json.vaani_route }}", "lead_capture", [1024, 6768])
    _ensure_if_equals(w, "Route Incoming Reply?", "={{ $json.vaani_route }}", "incoming_reply", [1248, 6912])
    _ensure_code_node(w, "Log Legacy Inbound (Silent)", LOG_LEGACY_JS, [1248, 7088])
    _ensure_noop(w, "NoOp - Legacy Inbound", [1472, 7088])

    con = w.setdefault("connections", {})
    con["Normalize Lead Lookup"] = {
        "main": [[{"node": "Vaani Engagement Router", "type": "main", "index": 0}]]
    }
    con["Vaani Engagement Router"] = {
        "main": [[{"node": "Route Lead Capture?", "type": "main", "index": 0}]]
    }
    con["Route Lead Capture?"] = {
        "main": [
            [{"node": "Prep New Lead Payload", "type": "main", "index": 0}],
            [{"node": "Route Incoming Reply?", "type": "main", "index": 0}],
        ]
    }
    con["Route Incoming Reply?"] = {
        "main": [
            [{"node": "Prep Existing Payload", "type": "main", "index": 0}],
            [{"node": "Log Legacy Inbound (Silent)", "type": "main", "index": 0}],
        ]
    }
    con["Log Legacy Inbound (Silent)"] = {
        "main": [[{"node": "NoOp - Legacy Inbound", "type": "main", "index": 0}]]
    }
    con["New or Existing"] = {"main": [[], []]}


def _patch_wf3_gate(w: dict) -> None:
    _ensure_code_node(w, "Check Vaani Managed WF3", WF3_GATE_JS, [0, 3280])
    _ensure_if_boolean(w, "Vaani Managed OK?", "={{ $json.vaani_managed_ok }}", [224, 3280])
    _ensure_code_node(w, "Skip Reply - Not Vaani Managed", LOG_LEGACY_JS, [448, 3408])
    _ensure_noop(w, "NoOp - Not Vaani Managed", [672, 3408])

    con = w.setdefault("connections", {})
    con["Read Leads - Reply Detection"] = {
        "main": [[{"node": "Check Vaani Managed WF3", "type": "main", "index": 0}]]
    }
    con["Check Vaani Managed WF3"] = {
        "main": [[{"node": "Vaani Managed OK?", "type": "main", "index": 0}]]
    }
    con["Vaani Managed OK?"] = {
        "main": [
            [{"node": "Check Lead Found", "type": "main", "index": 0}],
            [{"node": "Skip Reply - Not Vaani Managed", "type": "main", "index": 0}],
        ]
    }
    con["Skip Reply - Not Vaani Managed"] = {
        "main": [[{"node": "NoOp - Not Vaani Managed", "type": "main", "index": 0}]]
    }


def _ctwa_strict_block() -> str:
    helpers = CTWA_MATCH_HELPERS.replace("hashSlugsFromMsg", "_hashSlugsFromMsg").replace(
        "ctwaSlugHit", "_ctwaSlugHit"
    )
    return (
        "function _nm(s){return String(s||'').toLowerCase().replace(/\\bhii+\\b/g,'hi').replace(/\\s+/g,' ').trim().replace(/[.!?,]+$/g,'');}\n"
        + helpers
        + "\nfunction _ctwaTpl(p){const proj=String(p.project||'').trim();const slug=String(p.slug||'').trim();"
        "const pf=String(p.prefill||'').trim();return _nm(pf||('Interested in '+proj+', send me details #'+slug));}\n"
        f"const _cfg = {DEFAULT_PREFILLS_JSON};\n"
        "const _nt = _nm(text);\n"
        "let _ctwa = false;\n"
        "for (const p of _cfg) {\n"
        "  const proj = String(p.project || '').trim();\n"
        "  const slug = String(p.slug || '').trim();\n"
        "  const tpl = _ctwaTpl(p);\n"
        "  if (_nt === tpl) { _ctwa = true; break; }\n"
        "  if (_ctwaSlugHit(_nt, slug)) { _ctwa = true; break; }\n"
        "  if (_nt.includes('interested in') && _nt.includes(_nm(proj))) { _ctwa = true; break; }\n"
        "}\n"
        "if (!_ctwa && /^(hi|hello|hey|namaste)\\b/.test(_nt) && _nt.length <= 80) {\n"
        "  for (const p of _cfg) {\n"
        "    const slug = String(p.slug || '');\n"
        "    if (p.project && _nt.includes(_nm(p.project))) { _ctwa = true; break; }\n"
        "    if (slug && (_nt.includes(slug) || _ctwaSlugHit(_nt, slug))) { _ctwa = true; break; }\n"
        "  }\n"
        "}\n"
        f"if (_ctwa) source = 'ctwa_whatsapp'; // {CTWA_STRICT_MARKER}"
    )


def _patch_interakt_strict_ctwa(w: dict) -> None:
    n = _node_by_name(w, "Parse Interakt Inbound")
    if not n:
        return
    js = (n.get("parameters") or {}).get("jsCode", "")
    new_block = _ctwa_strict_block()
    old_loose = "if (hasReferral || ctwaPrefill) source = 'ctwa_whatsapp';"

    if CTWA_STRICT_MARKER in js:
        js = re.sub(
            r"function _nm\(s\).*?// " + re.escape(CTWA_STRICT_MARKER),
            lambda _m: new_block,
            js,
            count=1,
            flags=re.DOTALL,
        )
    elif "ctwa_strict_v1" in js:
        js = re.sub(
            r"function _nm\(s\).*?// ctwa_strict_v1",
            lambda _m: new_block,
            js,
            count=1,
            flags=re.DOTALL,
        )
    elif old_loose in js:
        js = js.replace(old_loose, new_block)
    else:
        return

    n["parameters"]["jsCode"] = js


def patch_vaani_engagement_gate(w: dict) -> dict:
    w = deepcopy(w)
    _set_js(w, "Vaani Engagement Router", ROUTER_JS)
    _patch_wf0_routing(w)
    _patch_wf3_gate(w)
    _patch_persist_vaani_managed(w)
    _patch_interakt_strict_ctwa(w)
    return w


def main() -> None:
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    w = patch_vaani_engagement_gate(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
