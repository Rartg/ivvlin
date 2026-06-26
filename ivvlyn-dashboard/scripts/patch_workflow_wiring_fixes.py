#!/usr/bin/env python3
"""
Fix broken n8n wiring discovered in Vaani workflow audit:
- Lead capture: Dedup Lead Capture → Normalize Phone → Lead Capture Already Processed?
- Normalize Lead Data: Indian 91-prefix on 10-digit mobiles
- Follow-up comparison: WA Enabled Check → Gate Email Comparison (skip when no email)
- Detach dead legacy dedup chain (Build Dedup Filter → Is Duplicate?)
"""

from __future__ import annotations

MARKER_PHONE = "[ivvlyn] indian phone e164"
MARKER_WIRING = "[ivvlyn] lead capture phone wiring v1"


def patch_lead_capture_phone_wiring(w: dict) -> dict:
    """Wire Normalize Phone into live lead-capture path; stop feeding dead dedup chain."""
    con = w.setdefault("connections", {})

    con["Webhook - Lead Capture"] = {
        "main": [[{"node": "Dedup Lead Capture", "type": "main", "index": 0}]]
    }
    con["Dedup Lead Capture"] = {
        "main": [[{"node": "Normalize Phone", "type": "main", "index": 0}]]
    }
    con["Normalize Phone"] = {
        "main": [[{"node": "Lead Capture Already Processed?", "type": "main", "index": 0}]]
    }

    # Legacy chain — no longer on lead-capture path (Supabase idempotency in Dedup Lead Capture).
    for dead in (
        "Build Dedup Filter",
        "Check Duplicate in Supabase",
        "Dedup Logic",
        "Is Duplicate?",
    ):
        if dead in con:
            con.pop(dead, None)

    return w


def patch_normalize_phone_indian_digits(w: dict) -> dict:
    """Match Extract Phone Number: only prepend 91 for 10-digit Indian mobiles."""
    for n in w.get("nodes", []):
        if n.get("name") != "Normalize Phone":
            continue
        code = (n.get("parameters") or {}).get("jsCode", "")
        if not code:
            return w
        old = "  if (phone.length === 10) {\n    phone = '91' + phone;\n  }"
        new = (
            "  // Only add 91 when exactly 10 Indian mobile digits\n"
            "  if (phone.length === 10 && /^[6-9]/.test(phone)) {\n"
            "    phone = '91' + phone;\n"
            "  }"
        )
        if old in code:
            n["parameters"]["jsCode"] = code.replace(old, new, 1)
        return w
    return w


def patch_normalize_lead_data_phone(w: dict) -> dict:
    """Ensure persisted leads always get E.164-style 91 prefix for Indian mobiles."""
    for n in w.get("nodes", []):
        if n.get("name") != "Normalize Lead Data":
            continue
        code = (n.get("parameters") or {}).get("jsCode", "")
        if not code or MARKER_PHONE in code:
            return w
        needle = (
            "const phone = digits(\n"
            "  item.phone ||\n"
            "  item.clean_phone ||\n"
            "  body.phone ||\n"
            "  body.senderId ||\n"
            "  body.messages?.[0]?.from ||\n"
            "  item.senderId ||\n"
            "  ''\n"
            ");"
        )
        replacement = (
            f"let phone = digits(\n"
            f"  item.phone ||\n"
            f"  item.clean_phone ||\n"
            f"  body.phone ||\n"
            f"  body.senderId ||\n"
            f"  body.messages?.[0]?.from ||\n"
            f"  item.senderId ||\n"
            f"  ''\n"
            f");\n"
            f"// {MARKER_PHONE}\n"
            f"if (phone.length === 10 && /^[6-9]/.test(phone)) phone = '91' + phone;"
        )
        if needle in code:
            n["parameters"]["jsCode"] = code.replace(needle, replacement, 1)
        return w
    return w


def patch_comparison_gate_wiring(w: dict) -> dict:
    """Reconnect Gate Email Comparison on follow-up comparison branch."""
    con = w.setdefault("connections", {})
    if "Gate Email Comparison" not in {n["name"] for n in w.get("nodes", [])}:
        return w

    wa = con.get("WA Enabled Check - Comparison", {}).get("main") or []
    if wa and wa[0] and wa[0][0].get("node") == "Claude - Email Comparison":
        wa[0] = [{"node": "Gate Email Comparison", "type": "main", "index": 0}]
        con["WA Enabled Check - Comparison"] = {"main": wa}

    con["Gate Email Comparison"] = {
        "main": [[{"node": "Email Comparison OK?", "type": "main", "index": 0}]]
    }
    con["Email Comparison OK?"] = {
        "main": [
            [{"node": "Claude - Email Comparison", "type": "main", "index": 0}],
            [{"node": "Update Lead - Email", "type": "main", "index": 0}],
        ]
    }
    con["Claude - Email Comparison"] = {
        "main": [[{"node": "Track Credit - Email", "type": "main", "index": 0}]]
    }
    return w


def patch_dedup_interakt_message_id(w: dict) -> dict:
    """Dedup must read Interakt id from ev.extra (Parse stores it there)."""
    for n in w.get("nodes", []):
        if n.get("name") != "Dedup Inbound Message":
            continue
        code = (n.get("parameters") or {}).get("jsCode", "")
        if not code:
            return w
        old = "interaktId: ev.interakt_message_id,"
        new = "interaktId: ev.extra?.interakt_message_id || ev.interakt_message_id || ev.extra?.wamid,"
        if old in code:
            n["parameters"]["jsCode"] = code.replace(old, new, 1)
        return w
    return w


def patch_workflow_wiring_fixes(w: dict) -> dict:
    w = patch_lead_capture_phone_wiring(w)
    w = patch_normalize_phone_indian_digits(w)
    w = patch_normalize_lead_data_phone(w)
    w = patch_comparison_gate_wiring(w)
    w = patch_dedup_interakt_message_id(w)
    return w
