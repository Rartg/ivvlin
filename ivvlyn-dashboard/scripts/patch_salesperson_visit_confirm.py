#!/usr/bin/env python3
"""Ensure site-visit confirms use Enrich Reply Salesperson (project SP), never client default."""

from __future__ import annotations

import json
import re
import sys
from copy import deepcopy
from pathlib import Path

MARKER = "[ivvlyn] salesperson visit confirm v2"
STAGE_MARKER = "[ivvlyn] stage enrich salesperson merge"

# Generic SSP client line — must never appear in customer-facing visit confirms when project SP exists
BLOCKED_PHONES = ("918319555230", "8319555230")


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def patch_messages_expr_lead_source(messages_expr: str) -> str:
    old = "const lead = firstJson('Rule-Based Scoring Engine');"
    new = (
        "let enrich = firstJson('Enrich Reply Salesperson');\n"
        "  const rb = firstJson('Rule-Based Scoring Engine');\n"
        "  const lead = { ...rb, ...enrich };"
    )
    if old in messages_expr:
        messages_expr = messages_expr.replace(old, new, 1)
    snap_old = (
        "'Salesperson name (MUST use on site visit confirm when set): ' + "
        "String(lead.primary_salesperson_name || client.salesperson_name || lead.assigned_to || '') + '\\\\n' +\\n"
        "    'Salesperson phone (project specialist — use on site visit confirm): ' + "
        "String(lead.primary_salesperson_phone || client.salesperson_phone || lead.salesperson_phone || '') + '\\\\n' +"
    )
    snap_new = (
        "'Salesperson name (MUST use on site visit confirm — REQUIRED when set): ' + "
        "String(lead.primary_salesperson_name || lead.assigned_to || '') + '\\\\n' +\\n"
        "    'Salesperson phone (project specialist — REQUIRED on site visit confirm): ' + "
        "String(lead.primary_salesperson_phone || '') + '\\\\n' +\\n"
        "    'Site visit rule: Use ONLY the Salesperson name and phone above. Never use any other number. ' +"
        "    'Format: Our specialist Priyanka will meet you — +91 74711 44333.\\\\n' +"
    )
    if snap_old in messages_expr:
        messages_expr = messages_expr.replace(snap_old, snap_new, 1)
    return messages_expr


def patch_claude_enhanced_messages(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Claude - Enhanced Vaani Reply":
            continue
        params = (n.get("parameters") or {}).get("bodyParameters") or {}
        for par in params.get("parameters") or []:
            if par.get("name") != "messages":
                continue
            v = par.get("value")
            if isinstance(v, str):
                par["value"] = patch_messages_expr_lead_source(v)
        return


def patch_stage_calculator_enrich_merge(w: dict) -> None:
    n = _node_by_name(w, "Stage Calculator")
    if not n:
        return
    js = (n.get("parameters") or {}).get("jsCode", "")
    if STAGE_MARKER in js:
        return
    merge = f"""
// {STAGE_MARKER}
try {{
  const en = $('Enrich Reply Salesperson').first().json || {{}};
  if (en.primary_salesperson_name) lead.primary_salesperson_name = en.primary_salesperson_name;
  if (en.primary_salesperson_phone) lead.primary_salesperson_phone = en.primary_salesperson_phone;
  if (en.salesperson_phone) lead.salesperson_phone = en.salesperson_phone;
  if (en.primary_project_name && !lead.primary_project_name) lead.primary_project_name = en.primary_project_name;
  if (en.primary_location_text && !lead.primary_location_text) lead.primary_location_text = en.primary_location_text;
  if (en.primary_map_link && !lead.primary_map_link) lead.primary_map_link = en.primary_map_link;
}} catch (e) {{}}
"""
    anchor = "lead = ($json && typeof $json === 'object') ? $json : {};\n}"
    if anchor in js and STAGE_MARKER not in js:
        js = js.replace(
            anchor,
            anchor
            + "\n"
            + merge,
            1,
        )
        n["parameters"]["jsCode"] = js
        return
    if "let lead = {};" in js and STAGE_MARKER not in js:
        js = js.replace("let lead = {};", "let lead = {};" + merge, 1)
        n["parameters"]["jsCode"] = js


def patch_site_visit_record_enrich(w: dict) -> None:
    n = _node_by_name(w, "Create Site Visit Record")
    if not n:
        return
    body = (n.get("parameters") or {}).get("jsonBody", "")
    if MARKER in body:
        return
    body = body.replace(
        "  const st = $('Stage Calculator').item.json || {};",
        "  const st = $('Stage Calculator').item.json || {};\n"
        "  let enrich = {};\n"
        "  try { enrich = $('Enrich Reply Salesperson').first().json || {}; } catch (e) {}\n"
        f"  // {MARKER}",
        1,
    )
    body = body.replace(
        "salesperson_phone: String(st.primary_salesperson_phone || st.salesperson_phone || c.salesperson_phone || '').replace(/\\D/g, ''),",
        "salesperson_phone: String(enrich.primary_salesperson_phone || st.primary_salesperson_phone || st.salesperson_phone || '').replace(/\\D/g, ''),",
        1,
    )
    body = body.replace(
        "assigned_to: String(st.primary_salesperson_name || c.salesperson_name || '').trim() || null,",
        "assigned_to: String(enrich.primary_salesperson_name || st.primary_salesperson_name || '').trim() || null,",
        1,
    )
    body = body.replace(
        "assigned_phone: String(st.primary_salesperson_phone || st.salesperson_phone || c.salesperson_phone || '').replace(/\\D/g, '') || null,",
        "assigned_phone: String(enrich.primary_salesperson_phone || st.primary_salesperson_phone || st.salesperson_phone || '').replace(/\\D/g, '') || null,",
        1,
    )
    n["parameters"]["jsonBody"] = body


def patch_format_thread_enrich(w: dict) -> None:
    n = _node_by_name(w, "Format Thread for Claude")
    if not n:
        return
    js = (n.get("parameters") or {}).get("jsCode", "")
    if "Enrich Reply Salesperson" in js:
        return
    js = js.replace(
        "const lead = $('Rule-Based Scoring Engine').first().json;",
        "const lead = $('Enrich Reply Salesperson').first().json;",
        1,
    )
    n["parameters"]["jsCode"] = js


def patch_parse_enhanced_reply_salesperson(js_path: Path) -> None:
    """Parse JS files are synced via deploy-natural-vaani-reply; skip if already patched."""
    text = js_path.read_text(encoding="utf-8")
    if "enforceProjectSalesperson" in text:
        return


def patch_salesperson_visit_confirm(w: dict) -> dict:
    w = deepcopy(w)
    patch_format_thread_enrich(w)
    patch_claude_enhanced_messages(w)
    patch_stage_calculator_enrich_merge(w)
    patch_site_visit_record_enrich(w)
    root = Path(__file__).resolve().parent
    for name in ("parse-enhanced-reply-vaani.js", "parse-enhanced-reply-minimal.js"):
        p = root / name
        if p.is_file():
            patch_parse_enhanced_reply_salesperson(p)
    return w


def main() -> None:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    w = patch_salesperson_visit_confirm(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
