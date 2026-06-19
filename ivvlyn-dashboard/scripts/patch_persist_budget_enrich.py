#!/usr/bin/env python3
"""PATCH Supabase lead after Budget Matcher with resolved project + meta form_id."""

from __future__ import annotations

import json
import sys
import uuid
from pathlib import Path

MARKER = "[ivvlyn] persist budget matcher enrich v1"
NODE_NAME = "Enrich Lead - Budget Match"


ENRICH_JS = f"""// {MARKER}
const bm = $input.first().json || {{}};
let persist = {{}};
try {{ persist = $('Persist Lead - Supabase').first().json || {{}}; }} catch (e) {{}}
const row = Array.isArray(persist) ? (persist[0] || {{}}) : persist;
const leadUuid = String(row.id || bm.id || '').trim();
if (!leadUuid) return [{{ json: {{ ...bm, lead_enrich_skipped: true }} }}];

const patch = {{}};
const proj = String(bm.primary_project_name || bm.primary_project?.display_name || '').trim();
if (proj) {{
  patch.primary_project_name = proj;
  patch.property_interest = proj;
  patch.ad_project = proj;
}}
const fid = String(bm.meta_form_id || bm.form_id || bm.extra?.form_id || '').trim();
if (fid) patch.campaign = 'meta_form:' + fid;

if (Object.keys(patch).length === 0) {{
  return [{{ json: {{ ...bm, lead_enrich_skipped: true }} }}];
}}

const base = String($env.SUPABASE_URL || '').replace(/\\/$/, '');
const key = String($env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
if (base && key) {{
  try {{
    await this.helpers.httpRequest({{
      method: 'PATCH',
      url: base + '/rest/v1/leads?id=eq.' + encodeURIComponent(leadUuid),
      headers: {{
        apikey: key,
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      }},
      body: patch,
      json: true,
    }});
  }} catch (e) {{
    /* non-fatal — welcome still sends */
  }}
}}

return [{{ json: {{ ...bm, lead_enriched: true, ...patch }} }}];
"""


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def _ensure_enrich_node(w: dict) -> None:
    bm = _node_by_name(w, "Budget Matcher")
    if not bm:
        return
    bx, by = bm.get("position") or [0, 0]
    existing = _node_by_name(w, NODE_NAME)
    if existing:
        existing.setdefault("parameters", {})["jsCode"] = ENRICH_JS
    else:
        w.setdefault("nodes", []).append(
            {
                "parameters": {"jsCode": ENRICH_JS},
                "id": str(uuid.uuid4()),
                "name": NODE_NAME,
                "type": "n8n-nodes-base.code",
                "typeVersion": 2,
                "position": [bx + 220, by],
            }
        )


def _rewire_budget_matcher(w: dict) -> None:
    con = w.setdefault("connections", {})
    bm_out = con.setdefault("Budget Matcher", {}).setdefault("main", [[]])[0]
    targets = {e.get("node") for e in bm_out if isinstance(e, dict)}
    downstream = []
    for e in bm_out:
        if not isinstance(e, dict):
            continue
        n = e.get("node")
        if n == NODE_NAME:
            continue
        downstream.append(e)
    if NODE_NAME not in targets:
        con["Budget Matcher"]["main"][0] = [{"node": NODE_NAME, "type": "main", "index": 0}]
    enrich_out = []
    for e in downstream:
        enrich_out.append(e)
    con[NODE_NAME] = {"main": [enrich_out]}


def patch_persist_budget_enrich(w: dict) -> dict:
    existing = _node_by_name(w, NODE_NAME)
    if existing and MARKER in (existing.get("parameters") or {}).get("jsCode", ""):
        return w
    _ensure_enrich_node(w)
    _rewire_budget_matcher(w)
    return w


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    wf = json.loads(path.read_text(encoding="utf-8"))
    patch_persist_budget_enrich(wf)
    sys.stdout.write(json.dumps(wf))
