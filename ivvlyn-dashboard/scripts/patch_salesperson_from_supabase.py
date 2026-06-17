#!/usr/bin/env python3
"""Pull project salesperson name + phone from Supabase into Vaani CRM snapshot."""

from __future__ import annotations

import json
import sys
from copy import deepcopy
from pathlib import Path

MARKER = "[ivvlyn] salesperson from supabase v1"

MATCH_PROJECT_JS = r"""
function norm(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function matchProject(list, lead) {
  const rawMsg = String(lead.message || lead.message_body || '').trim();
  const hash = rawMsg.toLowerCase().match(/#([a-z0-9_-]+)/);
  if (hash) {
    const tag = hash[1].replace(/[^a-z0-9]/g, '');
    const map = {
      miracle: 'singapore-miracle',
      marina: 'singapore-marina',
      onestreet: 'singapore-one-street',
      grandvirasat: 'the-grand-virasat',
      virasat: 'the-grand-virasat',
      oraclecity: 'oracle-city',
      luxuria: 'luxuria',
    };
    if (map[tag]) {
      const p = list.find((x) => norm(x.name) === map[tag]);
      if (p) return p;
    }
  }
  const hay = norm([
    lead.primary_project_name,
    lead.ad_project,
    lead.property_interest,
    lead.project,
    lead.message,
    lead.message_body,
  ].filter(Boolean).join(' '));
  if (!list.length) return null;
  if (hay) {
    const hit = list.find((p) => {
      if (!p) return false;
      const pn = norm(p.name);
      const pd = norm(p.display_name);
      return hay.includes(pd) || hay.includes(pn) || pd.includes(hay) || pn.includes(hay)
        || (pd && hay.includes(pd.split(' ').slice(-2).join(' ')));
    });
    if (hit) return hit;
    const hints = [
      [/miracle/i, 'singapore-miracle'],
      [/grand\s*virasat|virasat/i, 'the-grand-virasat'],
      [/one\s*street|onestreet/i, 'singapore-one-street'],
      [/marina/i, 'singapore-marina'],
      [/luxuria/i, 'luxuria'],
      [/oracle/i, 'oracle-city'],
    ];
    for (const [re, slug] of hints) {
      if (!re.test(hay)) continue;
      const p = list.find((x) => norm(x.name) === slug);
      if (p) return p;
    }
  }
  return list.find((p) => p && p.is_primary) || list[0] || null;
}
function cleanPhone(v) {
  const d = String(v || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 10) return '91' + d;
  return d;
}
"""

ENRICH_LEAD_JS = f"""// {MARKER}
{MATCH_PROJECT_JS}
const lead = $('Rule-Based Scoring Engine').first().json || {{}};
const itemJsons = $input.all().map((i) => i.json).filter((j) => j && typeof j === 'object');
let list = [];
if (itemJsons.length === 1 && Array.isArray(itemJsons[0])) {{
  list = itemJsons[0];
}} else {{
  list = itemJsons;
}}
const matched = matchProject(list, lead);
const cleanUrl = (u) => String(u || '').replace(/[\\r\\n\\t]+/g, '').trim();
const fromProj = matched && matched.brochure_url ? cleanUrl(matched.brochure_url) : '';
const fromVideo = matched && matched.video_url ? cleanUrl(matched.video_url) : '';
const projName = (matched && (matched.display_name || matched.name)) || lead.primary_project_name || '';
let clientName = '';
let clientPhone = '';
try {{
  const cj = $('Fetch Client Config 1').first().json;
  const c = Array.isArray(cj) ? (cj[0] || {{}}) : (cj || {{}});
  clientName = String(c.salesperson_name || '').trim();
  clientPhone = cleanPhone(c.salesperson_phone || '');
}} catch (e) {{}}
const spName = String(matched?.salesperson_name || lead.assigned_to || '').trim();
const spPhone = cleanPhone(matched?.salesperson_phone || lead.salesperson_phone || '');
return [{{ json: {{
  ...lead,
  primary_brochure_url: cleanUrl(lead.primary_brochure_url || fromProj || ''),
  primary_video_url: cleanUrl(lead.primary_video_url || fromVideo || ''),
  primary_project_name: projName,
  primary_map_link: cleanUrl(lead.primary_map_link || matched?.map_link || ''),
  primary_location_text: String(lead.primary_location_text || matched?.location_text || '').trim(),
  primary_salesperson_name: spName,
  primary_salesperson_phone: spPhone,
  salesperson_phone: spPhone || lead.salesperson_phone || '',
  alternate_brochure_url: cleanUrl(lead.alternate_brochure_url || ''),
  alternate_project_name: lead.alternate_project_name || '',
}} }}];
"""


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def patch_enrich_lead_salesperson(w: dict) -> None:
    n = _node_by_name(w, "Enrich Lead Brochure URL")
    if n:
        n.setdefault("parameters", {})["jsCode"] = ENRICH_LEAD_JS


def patch_budget_matcher_salesperson_fields(js: str) -> str:
    if "primary_salesperson_name" in js:
        return js
    insert = """
const primaryLocation = String(primaryProject?.location_text || '').trim();
const primarySpName = String(primaryProject?.salesperson_name || '').trim();
const primarySpPhone = String(primaryProject?.salesperson_phone || '').replace(/\\D/g, '');
"""
    if "const primaryName = primaryProject?.name || '';" in js:
        js = js.replace(
            "const primaryName = primaryProject?.name || '';",
            "const primaryName = primaryProject?.name || '';" + insert,
            1,
        )
    return js.replace(
        "  price_range_display: primaryProject?.price_range_display || ''\n}}];",
        "  price_range_display: primaryProject?.price_range_display || '',\n"
        "  primary_location_text: primaryLocation,\n"
        "  primary_salesperson_name: primarySpName,\n"
        "  primary_salesperson_phone: primarySpPhone\n"
        "}}];",
        1,
    )


def patch_budget_matcher_node(w: dict) -> None:
    n = _node_by_name(w, "Budget Matcher")
    if not n:
        return
    js = (n.get("parameters") or {}).get("jsCode", "")
    n["parameters"]["jsCode"] = patch_budget_matcher_salesperson_fields(js)


def patch_crm_snapshot_in_deploy(deploy_mod) -> None:
    old = (
        "'Salesperson phone (share on request or site visit confirm): ' + "
        "String(client.salesperson_phone || lead.salesperson_phone || '') + '\\\\n' +"
    )
    new = (
        "'Salesperson name (MUST use on site visit confirm when set): ' + "
        "String(lead.primary_salesperson_name || client.salesperson_name || lead.assigned_to || '') + '\\\\n' +\\n"
        "    'Salesperson phone (project specialist — use on site visit confirm): ' + "
        "String(lead.primary_salesperson_phone || client.salesperson_phone || lead.salesperson_phone || '') + '\\\\n' +"
    )
    if old in deploy_mod.MESSAGES_EXPR:
        deploy_mod.MESSAGES_EXPR = deploy_mod.MESSAGES_EXPR.replace(old, new, 1)

    old_guard = (
        "'\\\\nSalesperson contact: When the customer asks for a phone number, wants to call, or when confirming a site visit, "
        "always share the Salesperson phone from the CRM snapshot (format as +91 XXXXXXXXXX). Also share Project location and Project map link when confirming visits or when they ask for directions/address.' +"
    )
    new_guard = (
        "'\\\\nSalesperson contact: When confirming a site visit, ALWAYS include the salesperson FULL NAME from CRM snapshot "
        "(Salesperson name field) plus their phone (format +91 XXXXX XXXXX). Example: Hamare team member Sunita aapko receive karenge. Unka number hai: +91 96443 25000. "
        "Never say only \"team member\" without the name when CRM snapshot has a name. Also share Project location and Project map link.' +"
    )
    if old_guard in deploy_mod.SYSTEM_EXPR:
        deploy_mod.SYSTEM_EXPR = deploy_mod.SYSTEM_EXPR.replace(old_guard, new_guard, 1)


def patch_visit_map_salesperson_name(w: dict) -> None:
    n = _node_by_name(w, "Send Visit Map via WhatsApp")
    if not n:
        return
    js = (n.get("parameters") or {}).get("jsCode", "")
    if "primary_salesperson_name" in js and "Site visit contact:" in js:
        return
    js = js.replace(
        "let salesperson = '';\ntry {{\n  const cj = $('Fetch Client Config 1').first().json;\n  const c = Array.isArray(cj) ? (cj[0] || {{}}) : (cj || {{}});\n  salesperson = String(c.salesperson_phone || stage.salesperson_phone || '').replace(/\\D/g, '');\n}} catch (e) {{}}",
        f"let salesperson = '';\nlet salespersonName = '';\ntry {{\n  const cj = $('Fetch Client Config 1').first().json;\n  const c = Array.isArray(cj) ? (cj[0] || {{}}) : (cj || {{}});\n  salesperson = String(stage.primary_salesperson_phone || stage.salesperson_phone || c.salesperson_phone || '').replace(/\\D/g, '');\n  salespersonName = String(stage.primary_salesperson_name || c.salesperson_name || '').trim();\n}} catch (e) {{}} // {MARKER}",
        1,
    )
    js = js.replace(
        "body += '\\n\\n📞 Site visit contact: +' + sp;",
        "body += '\\n\\n📞 Site visit: ' + (salespersonName ? salespersonName + ' — +' : 'contact +') + sp;",
        1,
    )
    n["parameters"]["jsCode"] = js


def patch_salesperson_from_supabase(w: dict) -> dict:
    w = deepcopy(w)
    patch_enrich_lead_salesperson(w)
    patch_budget_matcher_node(w)
    patch_visit_map_salesperson_name(w)
    return w


def main() -> None:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    w = patch_salesperson_from_supabase(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
