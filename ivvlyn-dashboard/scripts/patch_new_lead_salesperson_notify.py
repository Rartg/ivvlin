#!/usr/bin/env python3
"""Notify project salesperson on WhatsApp ASAP when a genuinely new lead is captured."""

from __future__ import annotations

import json
import sys
import uuid
from copy import deepcopy
from pathlib import Path

import importlib.util

_sp_path = Path(__file__).resolve().parent / "patch_salesperson_from_supabase.py"
_spec = importlib.util.spec_from_file_location("patch_salesperson_from_supabase", _sp_path)
assert _spec and _spec.loader
_sp_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_sp_mod)
MATCH_PROJECT_JS = _sp_mod.MATCH_PROJECT_JS

_meta_path = Path(__file__).resolve().parent / "meta_form_project_map.js"
META_FORM_JS = _meta_path.read_text(encoding="utf-8") if _meta_path.is_file() else ""

MARKER = "[ivvlyn] new lead salesperson notify v2 ssp_sales_new_lead_9a"
IF_NODE = "New Lead for Notify?"
TRACK_NODE = "Track Salesperson - Interakt"
NOTIFY_NODE = "Notify Salesperson via WhatsApp"
NOOP = "No Operation, do nothing"

USE_INTERAKT_JS = (
    "(function(){ "
    "var prov = String($env.MESSAGING_PROVIDER || 'auto').toLowerCase(); "
    "var iKey = String($env.INTERAKT_API_KEY || '').trim(); "
    "if (prov === 'meta') return false; "
    "if (prov === 'interakt') return !!iKey; "
    "return !!iKey; "
    "})()"
)

WELCOME_NOTIFY_JSON_BODY = (
    "={{ (function(){ "
    "function metaGeneralSalesPhone(){var p=['919644324000','919644325000','919644327000','919644329000'];"
    "try{var e=String($env.SSP_GENERAL_SALES_PHONE||'').replace(/\\D/g,'');if(e.length>=10)return e.length===10?'91'+e:e;}catch(x){}"
    "return p[0];} "
    f"var useInterakt = {USE_INTERAKT_JS}; "
    "function fmtPhone(d) { "
    "  var t = String(d || '').replace(/\\D/g, ''); "
    "  if (t.length === 10) t = '91' + t; "
    "  return t; "
    "} "
    "function dispPhone(d) { "
    "  var t = fmtPhone(d); "
    "  if (t.length === 12 && t.startsWith('91')) return '+91 ' + t.slice(2, 7) + ' ' + t.slice(7); "
    "  return t ? '+' + t : ''; "
    "} "
    "var bm = $('Budget Matcher').first().json || {}; "
    "var lead = $('Normalize Lead Data').first().json || {}; "
    "var to = fmtPhone(bm.primary_salesperson_phone || bm.salesperson_phone || ''); "
    "if (!to) { try { var gas = $('Get Assigned Salesperson').first().json || {}; to = fmtPhone(gas.salesperson_phone || ''); } catch (e) {} } "
    "if (!to) { try { to = fmtPhone(metaGeneralSalesPhone()); } catch (e2) {} } "
    "if (!to) { try { var cc = $('Clean Client Config').first().json; var c = Array.isArray(cc) ? (cc[0] || {}) : (cc || {}); to = fmtPhone(c.salesperson_phone || ''); } catch (e) {} } "
    "if (!to) throw new Error('notify_missing_sales_phone'); "
    "var spName = String(bm.primary_salesperson_name || bm.assigned_to || 'Team').trim(); "
    "var spFirst = spName.split(/\\s+/)[0] || 'there'; "
    "var proj = String("
    "  (bm.primary_project && (bm.primary_project.display_name || bm.primary_project.name)) || "
    "  bm.primary_project_name || lead.ad_project || lead.primary_project_name || 'project'"
    ").trim(); "
    "var msgSnippet = String(lead.message || lead.message_body || '').substring(0, 220); "
    "var leadId = String(lead.lead_id || bm.lead_id || ''); "
    "var src = String(lead.source || lead.primary_source || ''); "
    "var tplName = String($env.SSP_WA_TPL_SALES_NEW_LEAD || 'ssp_sales_new_lead_9a').trim(); "
    "function tplSanitize(v){return String(v==null?'':v).replace(/[\\t\\r\\n]+/g,' ').replace(/ {3,}/g,'  ').trim().substring(0,1024);} "
    "var tplLang = String($env.INTERAKT_TEMPLATE_LANG || $env.SSP_WA_TEMPLATE_LANG || 'en').trim(); "
    "var leadPhone = fmtPhone(lead.phone || ''); "
    "var bodyVals = [proj, String(lead.name || 'Unknown'), leadPhone, leadId, src, msgSnippet].map(tplSanitize); "
    "if (useInterakt) { "
    "  var cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim(); "
    "  var ccNorm = cc.startsWith('+') ? cc : '+' + cc.replace(/\\D/g, ''); "
    "  var ccDigits = ccNorm.replace(/\\D/g, ''); "
    "  var local = to; "
    "  if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length); "
    "  if (!tplName) throw new Error('wa_sales_new_lead_template_missing'); "
    "  return { countryCode: ccNorm, phoneNumber: local, type: 'Template', "
    "    template: { name: tplName, languageCode: tplLang, bodyValues: bodyVals } }; "
    "} "
    "if (tplName) { "
    "  var params = bodyVals.map(function(p){ return { type: 'text', text: String(p || '').substring(0, 1024) }; }); "
    "  var langObj = {}; langObj.code = tplLang; "
    "  var tpl = {}; tpl.name = tplName; tpl.language = langObj; "
    "  tpl.components = [{ type: 'body', parameters: params }]; "
    "  var o = {}; o.messaging_product = 'whatsapp'; o.to = to; o.type = 'template'; o.template = tpl; "
    "  return o; "
    "} "
    "var body = '🆕 NEW LEAD — ' + proj + '\\n\\n'"
    "  + 'Name: ' + String(lead.name || 'Unknown') + '\\n'"
    "  + 'Phone: ' + String(lead.phone || '') + '\\n'"
    "  + 'Lead ID: ' + leadId + '\\n'"
    "  + 'Source: ' + src + '\\n'"
    "  + 'Message: ' + msgSnippet; "
    "body += '\\n\\nVaani is sending welcome + brochure now. Please call within 15 minutes!'; "
    "var inner = {}; inner.body = String(body).substring(0, 4096); "
    "var o2 = {}; o2.messaging_product = 'whatsapp'; o2.to = to; o2.type = 'text'; o2.text = inner; "
    "return o2; "
    "})() }}"
)

GET_ASSIGNED_SP_JS = f"""// {MARKER}
{META_FORM_JS}
{MATCH_PROJECT_JS}
function fmtPhone(d) {{
  const t = String(d || '').replace(/\\D/g, '');
  if (!t) return '';
  if (t.length === 10) return '91' + t;
  return t;
}}
const lead = $('Normalize Lead Data').first()?.json || {{}};
const save = $('Persist Lead - Supabase').first()?.json || {{}};
const clientId = String(lead.client_id || $env.SSP_CLIENT_ID || '').trim();
let matched = null;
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
    const list = Array.isArray(rows) ? rows : [];
    matched = matchProject(list, lead);
  }} catch (e) {{ matched = null; }}
}}
const spName = String(matched?.salesperson_name || lead.assigned_to || '').trim();
let salespersonPhone = fmtPhone(matched?.salesperson_phone || '');
if (!salespersonPhone) {{
  const client = $('Clean Client Config').first()?.json || {{}};
  salespersonPhone = fmtPhone(client.salesperson_phone || '');
}}
if (!salespersonPhone) {{
  salespersonPhone = fmtPhone(metaGeneralSalesPhone());
}}
if (!salespersonPhone) {{
  salespersonPhone = fmtPhone($env.SSP_SALESPERSON_PHONE || $env.SALESPERSON_PHONE || '');
}}
const row = Array.isArray(save) ? (save[0] || {{}}) : save;
return [
  {{
    json: {{
      ...lead,
      ...row,
      primary_project_name: matched?.display_name || matched?.name || lead.primary_project_name || '',
      primary_salesperson_name: spName,
      primary_salesperson_phone: salespersonPhone,
      salesperson_phone: salespersonPhone,
      assigned_to: spName || lead.assigned_to || '',
    }},
  }},
];
"""


TRACK_SP_JS = f"""// {MARKER}
function fmtPhone(d) {{
  const t = String(d || '').replace(/\\D/g, '');
  if (!t) return '';
  if (t.length === 10) return '91' + t;
  return t;
}}
const bm = $('Budget Matcher').first().json || {{}};
const spName = String(bm.primary_salesperson_name || 'Salesperson').trim();
const to = fmtPhone(bm.primary_salesperson_phone || bm.salesperson_phone || '');
const key = String($env.INTERAKT_API_KEY || '').trim();
if (key && to) {{
  try {{
    const cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim();
    const ccNorm = cc.startsWith('+') ? cc : '+' + cc.replace(/\\D/g, '');
    const ccDigits = ccNorm.replace(/\\D/g, '');
    let local = to;
    if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length);
    await this.helpers.httpRequest({{
      method: 'POST',
      url: 'https://api.interakt.ai/v1/public/track/users/',
      headers: {{ Authorization: 'Basic ' + key, 'Content-Type': 'application/json' }},
      body: {{ phoneNumber: local, countryCode: ccNorm, traits: {{ name: spName, role: 'salesperson' }} }},
      json: true,
    }});
  }} catch (e) {{ /* still attempt notify */ }}
}}
return [{{ json: bm }}];
"""


def _ensure_track_node(w: dict, position: list[int]) -> None:
    n = _node_by_name(w, TRACK_NODE)
    if n:
        n.setdefault("parameters", {})["jsCode"] = TRACK_SP_JS
        return
    w.setdefault("nodes", []).append(
        {
            "parameters": {"jsCode": TRACK_SP_JS},
            "id": str(uuid.uuid4()),
            "name": TRACK_NODE,
            "type": "n8n-nodes-base.code",
            "typeVersion": 2,
            "position": position,
        }
    )


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def patch_get_assigned_salesperson(w: dict) -> None:
    n = _node_by_name(w, "Get Assigned Salesperson")
    if not n:
        return
    n.setdefault("parameters", {})["jsCode"] = GET_ASSIGNED_SP_JS


def patch_welcome_notify_body(w: dict) -> None:
    n = _node_by_name(w, NOTIFY_NODE)
    if not n:
        return
    p = n.setdefault("parameters", {})
    p["jsonBody"] = WELCOME_NOTIFY_JSON_BODY
    n["onError"] = "continueRegularOutput"


def _ensure_if_node(w: dict, position: list[int]) -> None:
    n = _node_by_name(w, IF_NODE)
    if n:
        return
    w.setdefault("nodes", []).append(
        {
            "parameters": {
                "conditions": {
                    "options": {"caseSensitive": False, "typeValidation": "loose", "version": 2},
                    "conditions": [
                        {
                            "id": str(uuid.uuid4()),
                            "leftValue": "={{ !$json.is_duplicate }}",
                            "rightValue": True,
                            "operator": {"type": "boolean", "operation": "true"},
                        }
                    ],
                    "combinator": "and",
                },
                "options": {},
            },
            "id": str(uuid.uuid4()),
            "name": IF_NODE,
            "type": "n8n-nodes-base.if",
            "typeVersion": 2.2,
            "position": position,
        }
    )


def patch_new_lead_notify_wiring(w: dict) -> None:
    bm = _node_by_name(w, "Budget Matcher")
    if not bm:
        return
    bx, by = bm.get("position") or [0, 0]
    _ensure_if_node(w, [bx + 200, by - 160])
    _ensure_track_node(w, [bx + 420, by - 160])

    con = w.setdefault("connections", {})

    bm_out = con.setdefault("Budget Matcher", {}).setdefault("main", [[]])[0]
    if not any(isinstance(e, dict) and e.get("node") == IF_NODE for e in bm_out):
        bm_out.append({"node": IF_NODE, "type": "main", "index": 0})

    con[IF_NODE] = {
        "main": [
            [{"node": TRACK_NODE, "type": "main", "index": 0}],
            [{"node": NOOP, "type": "main", "index": 0}],
        ]
    }
    con[TRACK_NODE] = {
        "main": [[{"node": NOTIFY_NODE, "type": "main", "index": 0}]]
    }

    swa = con.get("Send WhatsApp to Lead", {}).get("main", [[]])
    if swa and swa[0]:
        con["Send WhatsApp to Lead"]["main"][0] = [
            e for e in swa[0] if not (isinstance(e, dict) and e.get("node") == NOTIFY_NODE)
        ]


def patch_new_lead_salesperson_notify(w: dict) -> dict:
    w = deepcopy(w)
    patch_get_assigned_salesperson(w)
    patch_welcome_notify_body(w)
    patch_new_lead_notify_wiring(w)
    return w


def main() -> None:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    w = patch_new_lead_salesperson_notify(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
