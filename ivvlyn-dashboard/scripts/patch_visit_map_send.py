#!/usr/bin/env python3
"""Wire project map_link into visit confirm: enrich lead, send map after stage calc, store maps_link."""

from __future__ import annotations

import json
import uuid

MARKER = "[ivvlyn] visit map link v3 interakt salesperson"
NODE_NAME = "Send Visit Map via WhatsApp"

SEND_VISIT_MAP_JS = f"""// {MARKER}
// Must run AFTER Stage Calculator (Log Outbound -> Stage Calculator -> this node).
function cfg() {{
  let cj = null;
  try {{ cj = $('Clean Client Config').first().json; }} catch (e) {{}}
  if (!cj) {{ try {{ cj = $('Fetch Client Config 1').first().json; }} catch (e2) {{ cj = null; }} }}
  const c = Array.isArray(cj) ? (cj[0] || {{}}) : (cj || {{}});
  return {{
    token: String(c.whatsapp_access_token || $env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim(),
    phoneId: String(c.whatsapp_phone_id || $env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim(),
  }};
}}

function cleanUrl(u) {{
  return String(u || '').replace(/[\\r\\n\\t]+/g, '').trim();
}}

function clientId() {{
  const stage = $('Stage Calculator').first().json || {{}};
  if (stage.client_id) return String(stage.client_id).trim();
  try {{
    const cj = $('Fetch Client Config 1').first().json;
    const c = Array.isArray(cj) ? (cj[0] || {{}}) : (cj || {{}});
    return String(c.id || '').trim();
  }} catch (e) {{}}
  try {{
    return String($('Rule-Based Scoring Engine').first().json.client_id || '').trim();
  }} catch (e2) {{}}
  return '';
}}

function projectHint() {{
  const stage = $('Stage Calculator').first().json || {{}};
  const fromStage = String(stage.primary_project_name || stage.ad_project || stage.property_interest || '').trim();
  if (fromStage) return fromStage;
  const reply = String(($('Parse Enhanced Reply').first().json || {{}}).reply_text || '');
  const m = reply.match(/\\b(Singapore\\s+(?:One Street|Marina|Miracle|Oracle(?:\\s+City)?))\\b/i);
  return m ? String(m[1]).trim() : '';
}}

async function fetchMapFromSupabase(projectHintText) {{
  const cid = clientId();
  const base = String($env.SUPABASE_URL || '').replace(/\\/$/, '');
  const key = String($env.SUPABASE_SERVICE_KEY || '').trim();
  if (!cid || !base || !key) return {{ mapLink: '', locationText: '' }};
  try {{
    const rows = await this.helpers.httpRequest({{
      method: 'GET',
      url: base + '/rest/v1/projects?client_id=eq.' + encodeURIComponent(cid) + '&is_active=eq.true&select=name,display_name,map_link,location_text,is_primary',
      headers: {{ apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json' }},
      json: true,
    }});
    const list = Array.isArray(rows) ? rows : [];
    const want = String(projectHintText || '').toLowerCase().replace(/-/g, ' ').trim();
    const match =
      list.find((p) => {{
        if (!p || !p.map_link) return false;
        const dn = String(p.display_name || p.name || '').toLowerCase();
        const nm = String(p.name || '').toLowerCase().replace(/-/g, ' ');
        return want && (dn.includes(want) || want.includes(dn) || nm.includes(want) || want.includes(nm));
      }}) ||
      list.find((p) => p && p.is_primary && p.map_link) ||
      list.find((p) => p && p.map_link) ||
      null;
    if (!match) return {{ mapLink: '', locationText: '' }};
    return {{
      mapLink: cleanUrl(match.map_link),
      locationText: String(match.location_text || '').trim(),
    }};
  }} catch (e) {{
    return {{ mapLink: '', locationText: '' }};
  }}
}}

const stage = $('Stage Calculator').first().json || {{}};
if (String(stage.next_stage || '') !== 'site_visit_booked') {{
  return [{{ json: {{ visit_map_skipped: true, reason: 'not_booked', next_stage: stage.next_stage || '' }} }}];
}}

const parsed = $('Parse Enhanced Reply').first().json || {{}};
const replyText = String(parsed.reply_text || '');

let {{ mapLink, locationText }} = await fetchMapFromSupabase.call(this, projectHint());

if (!mapLink) {{
  return [{{ json: {{ visit_map_skipped: true, reason: 'no_map_link', project_hint: projectHint() }} }}];
}}
if (replyText.includes(mapLink)) {{
  return [{{ json: {{ visit_map_skipped: true, reason: 'already_in_reply' }} }}];
}}

const ext = $('Extract Phone Number').first().json || {{}};
let to = String(ext.phone || ext.clean_phone || '').replace(/\\D/g, '');
if (to.length === 10) to = '91' + to;

const {{ token, phoneId }} = cfg();
let salesperson = '';
try {{
  const cj = $('Fetch Client Config 1').first().json;
  const c = Array.isArray(cj) ? (cj[0] || {{}}) : (cj || {{}});
  salesperson = String(stage.primary_salesperson_phone || stage.salesperson_phone || '').replace(/\\D/g, '');
}} catch (e) {{}}

const interaktKey = String($env.INTERAKT_API_KEY || '').trim();
const useInterakt = !!interaktKey && String($env.MESSAGING_PROVIDER || 'auto').toLowerCase() !== 'meta';

if (!to) {{
  return [{{ json: {{ visit_map_skipped: true, reason: 'missing_to' }} }}];
}}
if (!useInterakt && (!token || !phoneId)) {{
  return [{{ json: {{ visit_map_skipped: true, reason: 'missing_wa_creds_or_to' }} }}];
}}

const proj = projectHint() || 'Project';
let body = '📍 ' + proj + ' — site location';
if (locationText) body += '\\n' + locationText;
body += '\\n\\n' + mapLink;
if (salesperson) {{
  const sp = salesperson.length === 10 ? '91' + salesperson : salesperson;
  body += '\\n\\n📞 Site visit contact: +' + sp;
}}

let out;
if (useInterakt) {{
  const cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim();
  const ccNorm = cc.startsWith('+') ? cc : '+' + cc.replace(/\\D/g, '');
  const ccDigits = ccNorm.replace(/\\D/g, '');
  let local = to;
  if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length);
  out = await this.helpers.httpRequest({{
    method: 'POST',
    url: 'https://api.interakt.ai/v1/public/message/',
    headers: {{
      Authorization: 'Basic ' + interaktKey.replace(/[\\r\\n\\t ]+/g, ''),
      'Content-Type': 'application/json',
    }},
    body: {{
      countryCode: ccNorm,
      phoneNumber: local,
      type: 'Text',
      data: {{ message: body.substring(0, 4096) }},
    }},
    json: true,
  }});
}} else {{
  out = await this.helpers.httpRequest({{
    method: 'POST',
    url: 'https://graph.facebook.com/v18.0/' + phoneId + '/messages',
    headers: {{
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    }},
    body: {{
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: {{ body }},
    }},
    json: true,
  }});
}}

return [{{ json: {{ ...out, visit_map_sent: true, map_link: mapLink, map_body: body }} }}];
"""

ENRICH_OLD = """return [{ json: {
  ...lead,
  primary_brochure_url: mergedUrl,
  primary_project_name: projName,
  alternate_brochure_url: cleanUrl(lead.alternate_brochure_url || ''),
  alternate_project_name: lead.alternate_project_name || '',
}}];"""

ENRICH_NEW = """const mapFromProj = primary && primary.map_link ? cleanUrl(primary.map_link) : '';
const locFromProj = primary && primary.location_text ? String(primary.location_text).trim() : '';
return [{ json: {
  ...lead,
  primary_brochure_url: mergedUrl,
  primary_project_name: projName,
  primary_map_link: cleanUrl(lead.primary_map_link || mapFromProj || ''),
  primary_location_text: String(lead.primary_location_text || locFromProj || '').trim(),
  alternate_brochure_url: cleanUrl(lead.alternate_brochure_url || ''),
  alternate_project_name: lead.alternate_project_name || '',
}}];"""

ENRICH_LIVE_INSERT = """
const mapFromProj = cleanUrl(
  (typeof best !== 'undefined' && best && best.map_link) ||
  (typeof primary !== 'undefined' && primary && primary.map_link) ||
  ''
);
const locFromProj = String(
  (typeof best !== 'undefined' && best && best.location_text) ||
  (typeof primary !== 'undefined' && primary && primary.location_text) ||
  ''
).trim();
"""

ENRICH_LIVE_RETURN_OLD = """return [{ json: {
  ...lead,
  primary_brochure_url: cleanUrl(lead.primary_brochure_url || fromProj || ''),
  primary_project_name: projName,
  alternate_brochure_url: cleanUrl(lead.alternate_brochure_url || ''),
  alternate_project_name: lead.alternate_project_name || '',
}}];"""

ENRICH_LIVE_RETURN_NEW = """return [{ json: {
  ...lead,
  primary_brochure_url: cleanUrl(lead.primary_brochure_url || fromProj || ''),
  primary_project_name: projName,
  primary_map_link: cleanUrl(lead.primary_map_link || mapFromProj || ''),
  primary_location_text: String(lead.primary_location_text || locFromProj || '').trim(),
  alternate_brochure_url: cleanUrl(lead.alternate_brochure_url || ''),
  alternate_project_name: lead.alternate_project_name || '',
}}];"""

VISIT_BOOKED_BODY = (
    "={{ (() => {\n"
    "  const useInterakt = (function() { const prov = String($env.MESSAGING_PROVIDER || 'auto').toLowerCase(); const key = String($env.INTERAKT_API_KEY || '').trim(); if (prov === 'meta') return false; if (prov === 'interakt') return !!key; return !!key; })();\n"
    "  function fmtPhone(d) { let t = String(d || '').replace(/\\D/g, ''); if (t.length === 10) t = '91' + t; return t; }\n"
    "  function dispPhone(d) { const t = fmtPhone(d); if (t.length === 12 && t.startsWith('91')) return '+91' + t.slice(2); return t ? '+' + t : ''; }\n"
    "  function clean(v) { return String(v == null ? '' : v).replace(/[\\t\\r\\n]+/g, ' ').replace(/ {3,}/g, '  ').trim().substring(0, 1024); }\n"
    "  function fmtIst(iso) { const d = new Date(String(iso || '')); if (isNaN(d.getTime())) return String(iso || 'see chat'); return new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).format(d) + ' IST'; }\n"
    "  const cj = $('Fetch Client Config 1').first().json;\n"
    "  const c = Array.isArray(cj) ? (cj[0]||{}) : (cj||{});\n"
    "  const visit = $json || {};\n"
    "  const st = $('Stage Calculator').item.json || {};\n"
    "  const to = fmtPhone(visit.salesperson_phone || visit.assigned_phone || st.primary_salesperson_phone || st.salesperson_phone || c.salesperson_phone || '');\n"
    "  if (!to) throw new Error('visit_booked_notify_missing_sales_phone');\n"
    "  const leadPhone = dispPhone(st.phone || ($('Extract Phone Number').first().json || {}).phone || '');\n"
    "  const project = String(visit.project_name || st.primary_project_name || st.property_interest || '-').trim();\n"
    "  const when = fmtIst(visit.scheduled_at || st.scheduled_at || st.message_body || '');\n"
    "  const score = String(st.new_score || st.score || '').trim() || '-';\n"
    "  const leadId = String(st.lead_id || st.id || visit.lead_id || '').trim() || '-';\n"
    "  const tplName = String($env.SSP_WA_TPL_SALES_SITE_VISIT_BOOKED || 'ssp_sales_site_visit_booked').trim();\n"
    "  const tplLang = String($env.INTERAKT_TEMPLATE_LANG || $env.SSP_WA_TEMPLATE_LANG || 'en').trim();\n"
    "  const bodyVals = [st.name || 'Unknown', leadPhone, project, when, score, leadId].map(clean);\n"
    "  if (useInterakt) {\n"
    "    let cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim();\n"
    "    if (!cc.startsWith('+')) cc = '+' + cc.replace(/\\D/g, '');\n"
    "    const ccDigits = cc.replace(/\\D/g, '');\n"
    "    let local = to;\n"
    "    if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length);\n"
    "    return { countryCode: cc, phoneNumber: local, type: 'Template', template: { name: tplName, languageCode: tplLang, bodyValues: bodyVals } };\n"
    "  }\n"
    "  const params = bodyVals.map((p) => ({ type: 'text', text: String(p || '').substring(0, 1024) }));\n"
    "  return { messaging_product: 'whatsapp', to, type: 'template', template: { name: tplName, language: { code: tplLang }, components: [{ type: 'body', parameters: params }] } };\n"
    "})() }}"
)


def _find_stage_calculator_position(w: dict) -> list[int]:
    for n in w.get("nodes", []):
        if n.get("name") == "Stage Calculator":
            pos = n.get("position")
            if isinstance(pos, list) and len(pos) >= 2:
                return [pos[0] + 280, pos[1] + 120]
    return [2688, 3400]


def patch_enrich_lead_map(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Enrich Lead Brochure URL":
            continue
        code = n.get("parameters", {}).get("jsCode") or ""
        if "primary_map_link" in code:
            return
        if ENRICH_OLD in code:
            n.setdefault("parameters", {})["jsCode"] = code.replace(ENRICH_OLD, ENRICH_NEW, 1)
            return
        if ENRICH_LIVE_RETURN_OLD in code:
            n.setdefault("parameters", {})["jsCode"] = code.replace(
                ENRICH_LIVE_RETURN_OLD,
                ENRICH_LIVE_INSERT + ENRICH_LIVE_RETURN_NEW,
                1,
            )
            return
        raise SystemExit("Enrich Lead Brochure URL: expected return block not found")
    raise SystemExit("Enrich Lead Brochure URL node not found")


def patch_visit_map_nodes(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") == NODE_NAME:
            n.setdefault("parameters", {})["jsCode"] = SEND_VISIT_MAP_JS
            n["onError"] = "continueRegularOutput"
            return

    pos = _find_stage_calculator_position(w)
    w.setdefault("nodes", []).append(
        {
            "parameters": {"jsCode": SEND_VISIT_MAP_JS},
            "id": str(uuid.uuid4()),
            "name": NODE_NAME,
            "type": "n8n-nodes-base.code",
            "typeVersion": 2,
            "position": pos,
            "onError": "continueRegularOutput",
        }
    )


def patch_visit_map_connections(w: dict) -> None:
    """Map send runs AFTER Stage Calculator, not before Log Outbound."""
    con = w.setdefault("connections", {})
    send_wa = "Send Enhanced WA Reply"
    log_out = "Log Outbound Message"
    stage = "Stage Calculator"
    noop = "No Operation, do nothing"

    con[send_wa] = {"main": [[{"node": log_out, "type": "main", "index": 0}]]}
    con[NODE_NAME] = {"main": [[{"node": noop, "type": "main", "index": 0}]]}

    stage_rows = con.get(stage, {}).get("main") or [[]]
    row = list(stage_rows[0]) if stage_rows else []
    targets = {x.get("node") for x in row if isinstance(x, dict)}
    if NODE_NAME not in targets:
        row.append({"node": NODE_NAME, "type": "main", "index": 0})
    con[stage] = {"main": [row]}


def patch_notify_visit_booked(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Notify Salesperson - Visit Booked":
            continue
        n.setdefault("parameters", {})["jsonBody"] = VISIT_BOOKED_BODY
        return


def patch_visit_map_send(w: dict) -> dict:
    patch_enrich_lead_map(w)
    patch_visit_map_nodes(w)
    patch_visit_map_connections(w)
    patch_notify_visit_booked(w)
    return w


if __name__ == "__main__":
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    wf = json.loads(path.read_text(encoding="utf-8"))
    patch_visit_map_send(wf)
    sys.stdout.write(json.dumps(wf))
