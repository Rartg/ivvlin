#!/usr/bin/env python3
"""
CTWA welcome resend: existing phones on CTWA prefill still get 2-bubble welcome (not Claude reply).

Patches Dedup Logic, Is Duplicate?, Normalize Lead Data, Prep Persist Lead Request.
"""

from __future__ import annotations

import json
import sys
import uuid
from copy import deepcopy
from pathlib import Path

MARKER = "[ivvlyn] ctwa welcome resend v3 project-persist"
PREP_PERSIST_NODE = "Prep Persist Lead Request"

_RESOLVE_JS = (Path(__file__).resolve().parent / "ctwa_project_resolve.js").read_text(encoding="utf-8")

DEDUP_LOGIC_JS = f"""// {MARKER}
const original =
  $("Build Dedup Filter").first()?.json ||
  $("Normalize Phone").first()?.json ||
  {{}};

const rawFound = $("Check Duplicate in Supabase").first()?.json ?? null;
const foundRow = Array.isArray(rawFound)
  ? (rawFound[0] || null)
  : rawFound;

const src = String(original.source || original.primary_source || "").toLowerCase();
const isCtwa =
  src.includes("ctwa") ||
  original.ctwa_matched === true ||
  String(original.ctwa_matched).toLowerCase() === "true";

const isDuplicate = !!(foundRow && foundRow.phone);
const ctwa_welcome_resend = isDuplicate && isCtwa;

const genericName = (n) => {{
  const s = String(n || "").trim().toLowerCase();
  return !s || /^(whatsapp lead|unknown|user|lead|customer|demo|test)$/.test(s);
}};

const merged = {{
  ...original,
  is_duplicate: isDuplicate,
  ctwa_welcome_resend,
  existing_lead_id: foundRow?.lead_id || "",
  existing_sources: Array.isArray(foundRow?.sources) ? foundRow.sources : [],
  existing_row_index: isDuplicate ? 0 : -1,
  existing_lead: foundRow || {{}},
}};

if (ctwa_welcome_resend && foundRow) {{
  merged.lead_id = foundRow.lead_id || merged.lead_id;
  if (genericName(merged.name)) merged.name = foundRow.name || merged.name;
  merged.phone = merged.phone || foundRow.phone || "";
  merged.ctwa_matched = true;
}}

return [{{ json: merged }}];
"""

PREP_PERSIST_JS = f"""// {MARKER}
{_RESOLVE_JS}
let router = {{}};
try {{ router = $('Vaani Engagement Router').first().json || {{}}; }} catch (e) {{}}
const j = $input.first().json || {{}};
const supabase = String($env.SUPABASE_URL || '').replace(/\\/$/, '');
const resolvedProject = resolveCtwaProjectDisplay({{
  message: j.message || router.text || '',
  message_body: j.message_body || router.text || '',
  primary_project_name: j.primary_project_name || router.primary_project_name || '',
  property_interest: j.property_interest || router.ad_project || '',
  ad_project: j.ad_project || router.ad_project || '',
}});

let phone = String((j.phone || '') + '').replace(/\\D/g, '').trim();
if (phone.length === 10) phone = '91' + phone;

const body = {{
  name: String((j.name || 'Unknown') + '').trim(),
  phone: phone,
  email: String((j.email || '') + '').trim(),
  primary_source: String((j.primary_source || j.source || router.source || 'whatsapp_inbound') + '').trim(),
  message: String((j.message || router.text || '') + '').trim(),
  primary_project_name: resolvedProject || null,
  property_interest: resolvedProject || null,
  budget: j.budget,
  bhk_preference: j.bhk_preference,
  location_preference: j.location_preference,
  status: j.status,
  score: j.score,
  stage: j.stage,
  follow_up_step: j.follow_up_step,
  preferred_lang: j.preferred_lang,
  mode: j.mode,
  dnd: false,
  follow_up_paused: false,
  assigned_to: j.assigned_to || j.primary_salesperson_name || null,
  assigned_phone: j.assigned_phone || j.primary_salesperson_phone || null,
  instagram_psid: String((j.instagram_psid || '') + '').trim(),
  facebook_psid: String((j.facebook_psid || '') + '').trim(),
  preferred_channel: String((j.preferred_channel || 'whatsapp') + '').trim(),
  client_id: String((j.client_id || $env.SSP_CLIENT_ID || '1afe3351-fcc2-4aec-ba14-3b02666cddbb') + '').trim(),
  channel: String((j.channel || 'whatsapp') + '').trim(),
  vaani_managed: true,
}};

let method = 'POST';
let url = supabase + '/rest/v1/leads';

if (j.ctwa_welcome_resend && j.lead_id) {{
  method = 'PATCH';
  url = supabase + '/rest/v1/leads?lead_id=eq.' + encodeURIComponent(String(j.lead_id));
}} else {{
  body.lead_id = j.lead_id;
  body.created_at = j.created_at;
}}

return [{{
  json: {{
    ...j,
    persist_method: method,
    persist_url: url,
    persist_body: body,
  }},
}}];
"""

ORIGINAL_PERSIST_JSON_BODY = (
    '={{ JSON.stringify({\n'
    '  lead_id: $json.lead_id,\n'
    '  name: (($json.name || "Unknown") + "").trim(),\n'
    '  phone: (($json.phone || "") + "").replace(/\\D/g, "").trim(),\n'
    '  email: (($json.email || "") + "").trim(),\n'
    '  primary_source: (($json.primary_source || $json.source || "whatsapp_inbound") + "").trim(),\n'
    '  message: (($json.message || "") + "").trim(),\n'
    '  budget: $json.budget,\n'
    '  bhk_preference: $json.bhk_preference,\n'
    '  location_preference: $json.location_preference,\n'
    '  status: $json.status,\n'
    '  score: $json.score,\n'
    '  stage: $json.stage,\n'
    '  follow_up_step: $json.follow_up_step,\n'
    '  preferred_lang: $json.preferred_lang,\n'
    '  mode: $json.mode,\n'
    '  dnd: false,\n'
    '  follow_up_paused: false,\n'
    '  assigned_to: $json.assigned_to,\n'
    '  created_at: $json.created_at,\n'
    '  instagram_psid: (($json.instagram_psid || "") + "").trim(),\n'
    '  facebook_psid: (($json.facebook_psid || "") + "").trim(),\n'
    '  preferred_channel: (($json.preferred_channel || "whatsapp") + "").trim(),\n'
    '  client_id: (($json.client_id || "1afe3351-fcc2-4aec-ba14-3b02666cddbb") + "").trim(),\n'
    '  channel: (($json.channel || "whatsapp") + "").trim(),\n'
    '  vaani_managed: true\n'
    '}) }}\n'
)


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def _patch_dedup_logic(w: dict) -> None:
    n = _node_by_name(w, "Dedup Logic")
    if n:
        n.setdefault("parameters", {})["jsCode"] = DEDUP_LOGIC_JS


def _patch_is_duplicate_if(w: dict) -> None:
    n = _node_by_name(w, "Is Duplicate?")
    if not n:
        return
    conds = (n.get("parameters") or {}).get("conditions", {}).get("conditions", [])
    for c in conds:
        lv = str(c.get("leftValue", ""))
        if "is_duplicate" in lv and "ctwa_welcome_resend" not in lv:
            c["leftValue"] = "={{ $json.is_duplicate && !$json.ctwa_welcome_resend }}"
            return


def _strip_ctwa_inject(js: str) -> str:
    import re

    js = re.sub(
        r"/\*\* Shared CTWA → canonical SSP project display name[\s\S]*?"
        r"function resolveCtwaProjectDisplay\(lead\) \{[\s\S]*?\n\}\n",
        "",
        js,
    )
    while True:
        m = re.search(r"\n// \[ivvlyn\] ctwa welcome resend v\d+", js)
        if not m:
            break
        start = m.start()
        tail = js[m.start() :]
        end_m = re.search(
            r"if \(dedup\.ctwa_welcome_resend\) \{[\s\S]*?item\.ctwa_matched = true;\n\}\n",
            tail,
        )
        if not end_m:
            break
        end = m.start() + end_m.end()
        js = js[:start] + "\n" + js[end:]
    return js


def _patch_normalize_lead_data(w: dict) -> None:
    n = _node_by_name(w, "Normalize Lead Data")
    if not n:
        return
    js = (n.get("parameters") or {}).get("jsCode", "")
    js = _strip_ctwa_inject(js)
    inject = f"""
// {MARKER}
{_RESOLVE_JS}
let dedup = {{}};
try {{ dedup = $('Dedup Logic').first().json || {{}}; }} catch (e) {{}}
let router = {{}};
try {{ router = $('Vaani Engagement Router').first().json || {{}}; }} catch (e) {{}}
const ctwaProject = resolveCtwaProjectDisplay({{
  message: item.message || item.message_body || router.text || '',
  primary_project_name: item.primary_project_name || router.primary_project_name || '',
  property_interest: item.property_interest || router.ad_project || '',
  ad_project: item.ad_project || router.ad_project || '',
}});
if (ctwaProject) {{
  item.primary_project_name = ctwaProject;
  item.property_interest = ctwaProject;
  item.ad_project = ctwaProject;
}}
if (router.ctwa_matched) item.ctwa_matched = true;
if (router.ctwa_project_slug) item.ctwa_project_slug = String(router.ctwa_project_slug).trim();
if (dedup.ctwa_welcome_resend) {{
  const ex = dedup.existing_lead || {{}};
  if (ex.lead_id) item.lead_id = ex.lead_id;
  const gn = (v) => {{
    const s = String(v || '').trim().toLowerCase();
    return !s || /^(whatsapp lead|unknown|user|lead|customer|demo|test)$/.test(s);
  }};
  if (gn(item.name) && ex.name) item.name = ex.name;
  if (!item.phone && ex.phone) item.phone = ex.phone;
  item.ctwa_welcome_resend = true;
  item.ctwa_matched = true;
}}
"""
    js = js.replace("const item = $input.first()?.json || {};", "const item = $input.first()?.json || {};" + inject, 1)
    if "ad_project:" not in js:
        js = js.replace(
            "primary_source: source,",
            "primary_source: source,\n"
            "      ad_project: clean(item.ad_project || item.primary_project_name || item.property_interest || ''),\n"
            "      primary_project_name: clean(item.primary_project_name || item.ad_project || item.property_interest || ''),\n"
            "      property_interest: clean(item.property_interest || item.ad_project || item.primary_project_name || ''),\n",
            1,
        )
    n["parameters"]["jsCode"] = js


def _ensure_prep_persist_node(w: dict) -> None:
    persist = _node_by_name(w, "Persist Lead - Supabase")
    if not persist:
        return
    pos = persist.get("position") or [960, 6000]
    existing = _node_by_name(w, PREP_PERSIST_NODE)
    if existing:
        existing.setdefault("parameters", {})["jsCode"] = PREP_PERSIST_JS
    else:
        w.setdefault("nodes", []).append(
            {
                "parameters": {"jsCode": PREP_PERSIST_JS},
                "id": str(uuid.uuid4()),
                "name": PREP_PERSIST_NODE,
                "type": "n8n-nodes-base.code",
                "typeVersion": 2,
                "position": [pos[0] - 200, pos[1]],
            }
        )

    con = w.setdefault("connections", {})
    con["If"] = {
        "main": [
            [{"node": PREP_PERSIST_NODE, "type": "main", "index": 0}],
            [{"node": "No Operation, do nothing", "type": "main", "index": 0}],
        ]
    }
    con[PREP_PERSIST_NODE] = {
        "main": [[{"node": "Persist Lead - Supabase", "type": "main", "index": 0}]]
    }


def _patch_persist_lead(w: dict) -> None:
    n = _node_by_name(w, "Persist Lead - Supabase")
    if not n:
        return
    p = n.setdefault("parameters", {})
    p["method"] = "={{ $json.persist_method || 'POST' }}"
    p["url"] = "={{ $json.persist_url || ($env.SUPABASE_URL + '/rest/v1/leads') }}"
    p["jsonBody"] = "={{ JSON.stringify($json.persist_body) }}"


def patch_ctwa_welcome_resend(w: dict) -> dict:
    w = deepcopy(w)
    _patch_dedup_logic(w)
    _patch_is_duplicate_if(w)
    _patch_normalize_lead_data(w)
    _ensure_prep_persist_node(w)
    _patch_persist_lead(w)
    return w


def main() -> None:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    w = patch_ctwa_welcome_resend(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
