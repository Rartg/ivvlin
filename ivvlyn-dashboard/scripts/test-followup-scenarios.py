#!/usr/bin/env python3
"""Follow-up engine scenario tests (timing, guards, templates, filters)."""

from __future__ import annotations

import importlib.util
import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent

STEP_TIMING = [
    (1, 4, "whatsapp_properties", True),   # 4h, business hours
    (2, 24, "whatsapp_urgent", False),
    (3, 72, "whatsapp_social_proof", False),
    (4, 120, "whatsapp_comparison", False),
    (5, 192, "whatsapp_breakup", False),
    (6, 336, "move_to_cold", False),
]

TEMPLATES = [
    ("SSP_WA_TPL_FOLLOWUP_1", "ssp_followup_properties", 2),
    ("SSP_WA_TPL_FOLLOWUP_2", "ssp_followup_urgent", 3),
    ("SSP_WA_TPL_FOLLOWUP_3", "ssp_followup_social", 2),
    ("SSP_WA_TPL_FOLLOWUP_4", "ssp_followup_comparison", 2),
    ("SSP_WA_TPL_FOLLOWUP_5", "ssp_followup_breakup", 3),
]


def _load(path: Path, name: str):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def load_workflow() -> dict:
    for p in (Path("/tmp/wf-now.json"), Path("/tmp/wf-live.json"), REPO / ".wf-in.json"):
        if p.is_file():
            return json.loads(p.read_text(encoding="utf-8"))
    raise SystemExit("No workflow JSON — fetch live workflow first")


def apply_followup_patches(w: dict) -> dict:
    w = json.loads(json.dumps(w))
    followup = _load(ROOT / "patch_followup_whatsapp_only.py", "followup")
    templates = _load(ROOT / "patch_whatsapp_templates.py", "templates")
    followup.patch_followup_whatsapp_only(w)
    templates.patch_whatsapp_templates(w)
    return w


def simulate_smart_action(
    lead: dict,
    *,
    hours_since: float,
    business_hours: bool = True,
    templates_ready: bool = False,
) -> str:
    """Mirror Smart Action Calculator action_needed output."""
    step = int(lead.get("follow_up_step") or 0)
    paused = bool(lead.get("follow_up_paused"))
    cold_locked = bool(lead.get("cold_locked"))
    dnd = bool(lead.get("dnd"))
    human_mode = str(lead.get("mode") or "").lower() == "human"

    if not templates_ready or paused or cold_locked or dnd or human_mode or step == 0 or step >= 7:
        return "none"

    if step == 1 and hours_since >= 4 and business_hours:
        return "whatsapp_properties"
    if step == 1 and hours_since >= 4 and not business_hours:
        return "none"
    if step == 2 and hours_since >= 24:
        return "whatsapp_urgent"
    if step == 3 and hours_since >= 72:
        return "whatsapp_social_proof"
    if step == 4 and hours_since >= 120:
        return "whatsapp_comparison"
    if step == 5 and hours_since >= 192:
        return "whatsapp_breakup"
    if step == 6 and hours_since >= 336:
        return "move_to_cold"
    return "none"


def read_leads_eligible(lead: dict) -> bool:
    step = int(lead.get("follow_up_step") or 0)
    if step < 1 or step > 6:
        return False
    if lead.get("follow_up_paused"):
        return False
    if lead.get("dnd"):
        return False
    if lead.get("cold_locked"):
        return False
    if str(lead.get("status") or "").lower() in ("closed", "lost"):
        return False
    if str(lead.get("mode") or "").lower() == "human":
        return False
    return True


def test_timing_scenarios() -> None:
    base = {
        "follow_up_paused": False,
        "cold_locked": False,
        "dnd": False,
        "mode": "ai",
    }
    for step, hours, action, biz in STEP_TIMING:
        lead = {**base, "follow_up_step": step}
        got = simulate_smart_action(lead, hours_since=hours, business_hours=biz, templates_ready=True)
        assert got == action, f"step {step} @ {hours}h: expected {action}, got {got}"
        # just under threshold → none
        if hours > 4:
            early = simulate_smart_action(lead, hours_since=hours - 1, templates_ready=True)
            assert early == "none", f"step {step} early fire: {early}"


def test_guard_scenarios() -> None:
    base = {"follow_up_step": 2, "mode": "ai", "cold_locked": False, "dnd": False}
    assert simulate_smart_action({**base, "follow_up_paused": True}, hours_since=48) == "none"
    assert simulate_smart_action({**base, "dnd": True}, hours_since=48) == "none"
    assert simulate_smart_action({**base, "cold_locked": True}, hours_since=48) == "none"
    assert simulate_smart_action({**base, "mode": "human"}, hours_since=48) == "none"
    assert simulate_smart_action({**base, "follow_up_step": 0}, hours_since=48) == "none"
    assert simulate_smart_action({**base, "follow_up_step": 7}, hours_since=400) == "none"

    # templates not ready → no sends even if otherwise eligible
    assert (
        simulate_smart_action({**base, "follow_up_paused": False}, hours_since=48, templates_ready=False)
        == "none"
    )


def test_read_leads_filter() -> None:
    assert read_leads_eligible({"follow_up_step": 1, "follow_up_paused": False, "dnd": False, "mode": "ai"})
    assert not read_leads_eligible({"follow_up_step": 0, "follow_up_paused": False, "dnd": False, "mode": "ai"})
    assert not read_leads_eligible({"follow_up_step": 2, "follow_up_paused": True, "dnd": False, "mode": "ai"})


def test_merge_client_outputs_all_items(w: dict) -> None:
    js = ""
    for n in w.get("nodes", []):
        if n.get("name") == "Merge Client Into Lead":
            js = n.get("parameters", {}).get("jsCode", "")
            break
    assert "calcItems.map" in js, "Merge Client Into Lead must map all Smart Action items"
    assert "$input.first()" not in js, "Merge Client Into Lead must not drop to first item only"


def test_workflow_patches(w: dict) -> None:
    js = ""
    for n in w.get("nodes", []):
        if n.get("name") == "Smart Action Calculator":
            js = n.get("parameters", {}).get("jsCode", "")
            break
    assert "followup templates ready gate" in js, "templates ready gate missing"
    assert "SSP_FOLLOWUP_TEMPLATES_READY" in js

    read_url = ""
    for n in w.get("nodes", []):
        if n.get("name") == "Read Leads - Supabase":
            read_url = str(n.get("parameters", {}).get("url", ""))
            break
    assert "follow_up_paused=eq.false" in read_url

    send_nodes = [
        ("Send WhatsApp - Properties", TEMPLATES[0]),
        ("Send WhatsApp - Urgent", TEMPLATES[1]),
        ("Send WhatsApp - Social Proof", TEMPLATES[2]),
        ("Send WhatsApp - Email Nudge", TEMPLATES[3]),
        ("Send WhatsApp - Breakup", TEMPLATES[4]),
    ]
    for send_name, (tpl_env, tpl_default, _n) in send_nodes:
        node = next((n for n in w["nodes"] if n.get("name") == send_name), None)
        assert node, f"{send_name} missing"
        body = str(node.get("parameters", {}).get("jsonBody", ""))
        assert tpl_default in body, f"{send_name} missing default template {tpl_default}"
        assert "forceTpl" in body or "forceTpl = true" in body.replace(" ", ""), send_name

    con = w.get("connections", {})
    for noop in (
        "NoOp - Skip WA Properties",
        "NoOp - Skip WA Urgent",
        "NoOp - Skip WA Social Proof",
        "NoOp - Skip WA Comparison",
        "NoOp - Skip WA Breakup",
    ):
        assert con.get(noop) == {"main": [[]]}, f"{noop} must not advance step"


def test_template_defaults_resolve() -> None:
    """Template names always resolve from defaults — runtime needs Interakt approval."""
    env: dict[str, str] = {}
    for tpl_env, default, param_count in TEMPLATES:
        name = env.get(tpl_env, "").strip() or default
        assert name.startswith("ssp_followup_"), name
        assert param_count >= 2


def test_l278544_state() -> None:
    """Spam lead: unpausing is safe when templates gate is off and step is 0."""
    lead = {
        "follow_up_step": 0,
        "follow_up_paused": False,
        "dnd": False,
        "cold_locked": False,
        "mode": "ai",
    }
    assert not read_leads_eligible(lead)
    assert simulate_smart_action(lead, hours_since=100, templates_ready=False) == "none"
    assert simulate_smart_action(lead, hours_since=100, templates_ready=True) == "none"


def test_claude_expressions_no_nested_mustache(w: dict) -> None:
    """n8n breaks on {{ inside ={{ ... }} expressions (e.g. template {{1}} in rules text)."""
    claude_nodes = [
        "Claude - WhatsApp Urgent",
        "Claude - Properties Message",
        "Claude - Social Proof",
        "Claude - Breakup Message",
        "Claude - Email Comparison",
    ]
    for name in claude_nodes:
        node = next((n for n in w["nodes"] if n.get("name") == name), None)
        assert node, f"{name} missing"
        expr = ""
        for bp in (node.get("parameters", {}).get("bodyParameters") or {}).get("parameters") or []:
            if bp.get("name") == "messages":
                expr = str(bp.get("value") or "")
        if not expr:
            expr = str(node.get("parameters", {}).get("jsonBody") or "")
        assert expr.startswith("={{"), f"{name} must use n8n expression"
        inner = expr[3:-2] if expr.endswith("}}") else expr[3:]
        assert "{{" not in inner, f"{name} has nested {{ which breaks n8n parser"
        assert "{{1}}" not in expr, f"{name} still contains template mustache {{1}}"


def main() -> None:
    w = apply_followup_patches(load_workflow())

    test_timing_scenarios()
    test_guard_scenarios()
    test_read_leads_filter()
    test_template_defaults_resolve()
    test_l278544_state()
    test_workflow_patches(w)
    test_merge_client_outputs_all_items(w)
    test_claude_expressions_no_nested_mustache(w)

    print("OK followup-scenario tests (8 suites)")
    print("  Step timing: 1→4h, 2→24h, 3→72h, 4→120h, 5→192h, 6→336h")
    print("  Guards: paused, dnd, cold_locked, human, step 0/7, templates not ready")
    print("  Templates: defaults resolve; engine blocked until SSP_FOLLOWUP_TEMPLATES_READY=true")
    print("  Skip noops: do not advance follow_up_step")


if __name__ == "__main__":
    main()
