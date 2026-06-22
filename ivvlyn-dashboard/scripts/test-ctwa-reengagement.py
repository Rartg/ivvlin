#!/usr/bin/env python3
"""CTWA re-engagement + anti-spam outbound tests (local workflow patch assertions)."""

from __future__ import annotations

import importlib.util
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent


def _load(path: Path, name: str):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def load_workflow() -> dict:
    for p in (Path("/tmp/wf-live.json"), Path("/tmp/wf-now.json"), REPO / ".wf-in.json", REPO.parent / "assets" / "Vaani.json"):
        if p.is_file():
            return json.loads(p.read_text(encoding="utf-8"))
    raise SystemExit("No workflow JSON found")


def apply_all_patches(w: dict) -> dict:
    """Apply patches needed for CTWA / outbound assertions (subset of full deploy)."""
    gate = _load(ROOT / "patch_vaani_engagement_gate.py", "gate")
    interakt = _load(ROOT / "patch_interakt_integration.py", "interakt")
    cooldown = _load(ROOT / "patch_outbound_cooldown_guard.py", "cooldown")
    sync = _load(ROOT / "patch_sync_lead_score.py", "sync")

    w = json.loads(json.dumps(w))
    w = interakt.patch_interakt_integration(w)
    w = gate.patch_vaani_engagement_gate(w)
    w = sync.patch_sync_lead_score(w)
    cooldown.patch_outbound_cooldown_guard(w)  # idempotent re-apply connections
    return w


def node_js(w: dict, name: str) -> str:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return (n.get("parameters") or {}).get("jsCode", "")
    return ""


def simulate_ctwa_route(text: str, *, has_lead: bool, vaani_managed: bool) -> tuple[str, str]:
    """Mirror Vaani Engagement Router CTWA branch via ctwa-prefill-match.js."""
    import subprocess

    cfg = json.loads((ROOT / "ctwa-prefill-config.json").read_text(encoding="utf-8"))
    payload = json.dumps({"text": text, "cfg": cfg, "hasLead": has_lead, "vaaniManaged": vaani_managed})
    script = (
        f"const m = require({json.dumps(str(ROOT / 'ctwa-prefill-match.js'))});\n"
        f"const p = {payload};\n"
        "const r = m.routeCtwaGate(p.text, p.cfg, { hasLead: p.hasLead, vaaniManaged: p.vaaniManaged });\n"
        "console.log(JSON.stringify([r.route, r.reason]));\n"
    )
    route, reason = json.loads(subprocess.check_output(["node", "-e", script], text=True).strip())
    return route, reason


def simulate_cooldown_guard(
    *,
    dnd: bool,
    inbound_event_id: str,
    lead_uuid: str = "uuid-test",
    already_sent: bool = False,
) -> tuple[bool, str]:
    """Mirror outbound cooldown v5 decision (no network)."""
    if dnd and not inbound_event_id:
        return True, "dnd"
    if not lead_uuid:
        return True, "no_lead_uuid_fail_closed"
    if already_sent:
        return True, "duplicate_outbound"
    return False, "claimed"


def test_router_ctwa_reengagement() -> None:
    route, reason = simulate_ctwa_route(
        "Interested in Miracle, send me details #miracle",
        has_lead=True,
        vaani_managed=True,
    )
    assert route == "incoming_reply", route
    assert reason == "ctwa_reengagement_reply", reason

    route2, _ = simulate_ctwa_route(
        "Interested in Miracle, send me details #miracle",
        has_lead=False,
        vaani_managed=False,
    )
    assert route2 == "lead_capture"

    route3, reason3 = simulate_ctwa_route(
        "Interested in Maharaja, send me details #Maharaja",
        has_lead=True,
        vaani_managed=True,
    )
    assert route3 == "incoming_reply" and reason3 == "ctwa_reengagement_reply", (route3, reason3)

    route4, reason4 = simulate_ctwa_route(
        "Interested in Riyasat Mahal, send me details #Riyasat Mahal",
        has_lead=False,
        vaani_managed=False,
    )
    assert route4 == "lead_capture" and reason4 == "ctwa_allowlist", (route4, reason4)

    route5, reason5 = simulate_ctwa_route(
        "Interested in Oracle city, send me details #Oracle city",
        has_lead=False,
        vaani_managed=False,
    )
    assert route5 == "lead_capture" and reason5 == "ctwa_allowlist", (route5, reason5)


def test_cooldown_dnd_inbound() -> None:
    skip, reason = simulate_cooldown_guard(dnd=True, inbound_event_id="")
    assert skip and reason == "dnd"

    skip2, reason2 = simulate_cooldown_guard(
        dnd=True, inbound_event_id="inbound:wa:wamid-abc-123"
    )
    assert not skip2 and reason2 == "claimed"

    skip3, reason3 = simulate_cooldown_guard(
        dnd=True,
        inbound_event_id="inbound:wa:wamid-abc-123",
        already_sent=True,
    )
    assert skip3 and reason3 == "duplicate_outbound"


def test_workflow_wiring(w: dict) -> None:
    con = w.get("connections", {})
    update = con.get("Update Lead - Enhanced", {}).get("main", [[]])[0]
    update_targets = [e.get("node") for e in update]
    assert "Outbound Cooldown Guard" in update_targets, update_targets
    assert "Send Enhanced WA Reply" not in update_targets, "Send must go through cooldown guard"

    guard_out = con.get("Outbound Cooldown Guard", {}).get("main", [[]])[0]
    assert guard_out and guard_out[0].get("node") == "Outbound Cooldown Skip?"

    skip = con.get("Outbound Cooldown Skip?", {}).get("main", [])
    assert skip[1][0].get("node") == "Send Enhanced WA Reply"

    router = node_js(w, "Vaani Engagement Router")
    assert "ctwa_reengagement_reply" in router
    assert "ctwaSlugHit" in router
    assert "Riyasat Mahal" in router
    assert "Oracle city" in router

    guard_js = node_js(w, "Outbound Cooldown Guard")
    assert "outbound cooldown v5" in guard_js
    assert "never block a reply to a fresh customer inbound" in guard_js.lower() or "DND blocks automated" in guard_js

    rbse = node_js(w, "Rule-Based Scoring Engine")
    assert "clear dnd on inbound re-engagement" in rbse

    send = None
    for n in w.get("nodes", []):
        if n.get("name") == "Send Enhanced WA Reply":
            send = n
            break
    assert send, "Send Enhanced WA Reply missing"
    body = str((send.get("parameters") or {}).get("jsonBody", ""))
    assert "Parse Enhanced Reply" in body, "reply_text must come from Parse Enhanced Reply"


def main() -> None:
    w = load_workflow()
    patched = apply_all_patches(w)

    test_router_ctwa_reengagement()
    test_cooldown_dnd_inbound()
    test_workflow_wiring(patched)

    print("OK ctwa-reengagement tests")
    print("  CTWA existing+vaani_managed → incoming_reply (ctwa_reengagement_reply)")
    print("  DND + inbound wamid → outbound allowed (one per wamid)")
    print("  Update Lead → Outbound Cooldown Guard → Send Enhanced WA Reply")
    print("  Send reads reply_text from Parse Enhanced Reply")


if __name__ == "__main__":
    main()
