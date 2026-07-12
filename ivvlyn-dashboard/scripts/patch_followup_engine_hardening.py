#!/usr/bin/env python3
"""Harden Vaani Follow-Up Engine node references and phone handling."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

MARKER = "[ivvlyn] followup engine hardening v1"

FOLLOWUP_SEND_NODES = (
    "Send WhatsApp - Properties",
    "Send WhatsApp - Urgent",
    "Send WhatsApp - Social Proof",
    "Send WhatsApp - Breakup",
    "Send WhatsApp - Email Nudge",
)

FOLLOWUP_NOTIFY_NODES = (
    "Notify Salesperson - Cold Lead",
    "Notify Salesperson - Email",
)

SITE_VISIT_GUARD_MARKER = "[ivvlyn] followup site visit guard"

USE_INTERAKT_JS = (
    "(function(){ "
    "var prov = String($env.MESSAGING_PROVIDER || 'auto').toLowerCase(); "
    "var iKey = String($env.INTERAKT_API_KEY || '').trim(); "
    "if (prov === 'meta') return false; "
    "if (prov === 'interakt') return !!iKey; "
    "return !!iKey; "
    "})()"
)

FOLLOWUP_WA_URL = (
    "={{ (function(){ "
    f"// {MARKER}\n"
    f"if ({USE_INTERAKT_JS}) return 'https://api.interakt.ai/v1/public/message/'; "
    "var lead = $json || {}; "
    "try { lead = $('Merge Client Into Lead').item.json || lead; } catch (e) {} "
    "var id = String(lead.wa_phone_id || $env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim(); "
    "if (!id) throw new Error('followup_missing_wa_phone_id'); "
    "return 'https://graph.facebook.com/v18.0/' + id + '/messages'; "
    "})() }}"
)

FOLLOWUP_WA_AUTH = (
    "={{ (function(){ "
    f"// {MARKER}\n"
    f"if ({USE_INTERAKT_JS}) return 'Basic ' + String($env.INTERAKT_API_KEY || '').trim().replace(/[\\r\\n\\t ]+/g, ''); "
    "var lead = $json || {}; "
    "try { lead = $('Merge Client Into Lead').item.json || lead; } catch (e) {} "
    "var t = String(lead.wa_token || $env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim(); "
    "t = t.replace(/[\\r\\n\\t \\u00a0]+/g, ''); "
    "if (!t) throw new Error('followup_missing_wa_token'); "
    "return 'Bearer ' + t; "
    "})() }}"
)

PHONE_FIX_OLD = (
    "function ivvPhone(raw){var d=String(raw||'').replace(/\\D/g,'');"
    "if(d.length===10)d='91'+d;return d;}"
)

PHONE_FIX_NEW = (
    "function ivvPhone(raw){var d=String(raw||'').replace(/\\D/g,'');"
    "if(d.startsWith('9191')&&d.length===14&&/^[6-9]/.test(d.slice(4)))d='91'+d.slice(4);"
    "if(d.length===10&&/^[6-9]/.test(d))d='91'+d;return d;}"
)

INLINE_PHONE_FIX_OLD = (
    "var digits = rawTo.replace(/\\D/g, ''); "
    "if (digits.length === 10) digits = '91' + digits; "
    "if (!digits) throw"
)

INLINE_PHONE_FIX_NEW = (
    "var digits = rawTo.replace(/\\D/g, ''); "
    "if (digits.startsWith('9191') && digits.length === 14 && /^[6-9]/.test(digits.slice(4))) digits = '91' + digits.slice(4); "
    "if (digits.length === 10 && /^[6-9]/.test(digits)) digits = '91' + digits; "
    "if (!digits) throw"
)


def _node_by_name(workflow: dict[str, Any], name: str) -> dict[str, Any]:
    for node in workflow.get("nodes", []):
        if node.get("name") == name:
            return node
    raise SystemExit(f"Node not found: {name}")


def _set_header(parameters: dict[str, Any], name: str, value: str) -> None:
    headers = parameters.setdefault("headerParameters", {}).setdefault("parameters", [])
    for header in headers:
        if header.get("name") == name:
            header["value"] = value
            return
    headers.append({"name": name, "value": value})


def _dedupe_content_type(parameters: dict[str, Any]) -> None:
    headers = parameters.setdefault("headerParameters", {}).setdefault("parameters", [])
    seen = False
    cleaned = []
    for header in headers:
        if str(header.get("name", "")).lower() == "content-type":
            if seen:
                continue
            header["name"] = "Content-Type"
            header["value"] = "application/json"
            seen = True
        cleaned.append(header)
    if not seen:
        cleaned.append({"name": "Content-Type", "value": "application/json"})
    parameters["headerParameters"]["parameters"] = cleaned


def _patch_url_auth(node: dict[str, Any]) -> None:
    parameters = node.setdefault("parameters", {})
    parameters["url"] = FOLLOWUP_WA_URL
    parameters["sendHeaders"] = True
    parameters["authentication"] = "none"
    _set_header(parameters, "Authorization", FOLLOWUP_WA_AUTH)
    _dedupe_content_type(parameters)


def _patch_followup_phone_body(node: dict[str, Any]) -> None:
    parameters = node.setdefault("parameters", {})
    body = parameters.get("jsonBody")
    if not isinstance(body, str):
        return
    if PHONE_FIX_OLD in body:
        body = body.replace(PHONE_FIX_OLD, PHONE_FIX_NEW)
    if INLINE_PHONE_FIX_OLD in body:
        body = body.replace(INLINE_PHONE_FIX_OLD, INLINE_PHONE_FIX_NEW)
    parameters["jsonBody"] = body


def _patch_smart_action_site_visit_guard(workflow: dict[str, Any]) -> None:
    node = _node_by_name(workflow, "Smart Action Calculator")
    parameters = node.setdefault("parameters", {})
    code = parameters.get("jsCode")
    if not isinstance(code, str):
        raise SystemExit("Smart Action Calculator: missing jsCode")
    # Normalize earlier deployments where multiple patchers inserted the same guard
    # under different markers, which causes `const visitStage` redeclaration.
    code = code.replace(
        "  const visitStage = String(item.json.stage || '').toLowerCase();\n"
        "  if (visitStage === 'site_visit_booked' || visitStage === 'site_visit_completed') {\n"
        "    item.json.action_needed = 'none';\n"
        "    item.json.new_score = score;\n"
        "    item.json.new_status = oldStatus || item.json.status;\n"
        "    item.json.new_step = step;\n"
        "    item.json.old_status = oldStatus;\n"
        "    item.json.notify_owner = false;\n"
        "    item.json.set_cold_locked = false;\n"
        "    continue;\n"
        "  }\n\n",
        "",
    )
    import re

    code = re.sub(
        r"\n\s*// \[ivvlyn\][^\n]*visit engine owns booked/completed leads\n"
        r"\s*const visitStage = String\(item\.json\.stage \|\| ''\)\.toLowerCase\(\);\n"
        r"\s*if \(visitStage === 'site_visit_booked' \|\| visitStage === 'site_visit_completed'\) \{\n"
        r"(?:\s*item\.json\.[^\n]+\n)+"
        r"\s*continue;\n"
        r"\s*\}\n+",
        "\n",
        code,
    )
    needle = "  let actionNeeded = 'none';\n  let newStep = step;\n"
    guard = (
        "\n"
        f"  // {SITE_VISIT_GUARD_MARKER} - visit manager owns booked/completed leads\n"
        "  const visitStage = String(item.json.stage || '').toLowerCase();\n"
        "  if (visitStage === 'site_visit_booked' || visitStage === 'site_visit_completed') {\n"
        "    item.json.action_needed = 'none';\n"
        "    item.json.new_score = score;\n"
        "    item.json.new_status = oldStatus || item.json.status;\n"
        "    item.json.new_step = step;\n"
        "    item.json.old_status = oldStatus;\n"
        "    item.json.notify_owner = false;\n"
        "    item.json.set_cold_locked = false;\n"
        "    continue;\n"
        "  }\n"
    )
    if needle not in code:
        raise SystemExit("Smart Action Calculator: insertion point not found")
    parameters["jsCode"] = code.replace(needle, needle + guard, 1)


def _notify_body(cold: bool) -> str:
    body_js = (
        "var body = 'COLD LEAD - 15 day cycle complete\\n\\nClient: Sarthak Singapore Group\\nLead: ' + "
        "String(lead.name || '') + '\\nPhone: ' + String(lead.phone || '') + '\\nScore: ' + "
        "String(lead.new_score || '') + '\\nBudget: ' + String(lead.budget || 'N/A') + '\\nSource: ' + "
        "String(lead.source || 'N/A') + '\\n\\nVaani has been locked out. Salesperson must handle this lead manually.';"
        if cold
        else "var body = 'Comparison message sent to ' + String(lead.name || 'lead') + ' | Score: ' + String(lead.new_score || '');"
    )
    return (
        "={{ (function(){ "
        f"// {MARKER}\n"
        "function salesTo(){ "
        "var lead = {}; try { lead = $('Merge Client Into Lead').item.json || {}; } catch(e) {} "
        "var t = String(lead.primary_salesperson_phone || lead.salesperson || lead.salesperson_phone || '').replace(/\\D/g, ''); "
        "if (t.startsWith('9191') && t.length === 14 && /^[6-9]/.test(t.slice(4))) t = '91' + t.slice(4); "
        "if (t.length === 10 && /^[6-9]/.test(t)) t = '91' + t; "
        "return t; "
        "} "
        "var lead = {}; try { lead = $('Route By Action').item.json || {}; } catch(e) {} "
        f"{body_js} "
        f"var useInterakt = {USE_INTERAKT_JS}; "
        "var to = salesTo(); "
        "if (!to) throw new Error('notify_missing_sales_phone'); "
        "if (useInterakt) { "
        "var cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim(); "
        "var ccNorm = cc.startsWith('+') ? cc : '+' + cc.replace(/\\D/g, ''); "
        "var ccDigits = ccNorm.replace(/\\D/g, ''); "
        "var local = to; "
        "if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length); "
        "return JSON.stringify({ countryCode: ccNorm, phoneNumber: local, type: 'Text', data: { message: String(body || '').substring(0, 4096) } }); "
        "} "
        "return JSON.stringify({ messaging_product: 'whatsapp', to: to, type: 'text', text: { body: String(body || '').substring(0, 4096) } }); "
        "})() }}"
    )


def patch_followup_engine_hardening(workflow: dict[str, Any]) -> dict[str, Any]:
    _patch_smart_action_site_visit_guard(workflow)

    for name in FOLLOWUP_SEND_NODES:
        node = _node_by_name(workflow, name)
        _patch_url_auth(node)
        _patch_followup_phone_body(node)

    for name in FOLLOWUP_NOTIFY_NODES:
        node = _node_by_name(workflow, name)
        _patch_url_auth(node)
        node.setdefault("parameters", {})["jsonBody"] = _notify_body(cold=name == "Notify Salesperson - Cold Lead")

    return workflow


def main() -> None:
    if len(sys.argv) not in (2, 3):
        raise SystemExit("usage: patch_followup_engine_hardening.py INPUT_JSON [OUTPUT_JSON]")
    input_path = Path(sys.argv[1])
    output_path = Path(sys.argv[2]) if len(sys.argv) == 3 else input_path
    workflow = json.loads(input_path.read_text(encoding="utf-8"))
    patch_followup_engine_hardening(workflow)
    output_path.write_text(json.dumps(workflow, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"patched follow-up engine hardening: {output_path}")


if __name__ == "__main__":
    main()
