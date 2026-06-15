#!/usr/bin/env python3
"""Apply welcome + salesperson hotfix patches to live Vaani workflow JSON."""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"


def _load(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / filename)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def apply_hotfix(w: dict) -> dict:
    intro = _load("intro", "patch_intro_video_interakt.py")
    interakt = _load("interakt", "patch_interakt_integration.py")
    wa_tpl = _load("wa_tpl", "patch_whatsapp_templates.py")
    welcome = _load("welcome", "patch_welcome_first_touch.py")
    visit_map = _load("visit_map", "patch_visit_map_send.py")
    gate = _load("gate", "patch_vaani_engagement_gate.py")
    ctwa = _load("ctwa", "patch_ctwa_welcome_resend.py")
    salesperson = _load("salesperson", "patch_salesperson_from_supabase.py")
    ctwa_prod = _load("ctwa_prod", "patch_ctwa_production.py")
    visit_sp = _load("visit_sp", "patch_salesperson_visit_confirm.py")
    site_visit = _load("site_visit", "patch_site_visit_record.py")
    deploy = _load("deploy", "deploy-natural-vaani-reply.py")

    w = intro.patch_intro_video_interakt(w)
    w = interakt.patch_interakt_integration(w)
    w = wa_tpl.patch_whatsapp_templates(w)
    w = welcome.patch_welcome_first_touch(w)
    w = visit_map.patch_visit_map_send(w)
    w = gate.patch_vaani_engagement_gate(w)
    w = ctwa.patch_ctwa_welcome_resend(w)
    w = salesperson.patch_salesperson_from_supabase(w)
    w = ctwa_prod.patch_ctwa_production(w)
    w = visit_sp.patch_salesperson_visit_confirm(w)
    w = site_visit.patch_site_visit_record(w)
    deploy.patch_claude_enhanced_node(w)
    deploy.patch_parse_node(w)

    followup = _load("followup", "patch_followup_whatsapp_only.py")
    w = followup.patch_followup_whatsapp_only(w)
    return w


def strip_for_put(w: dict) -> dict:
    return {
        "name": w["name"],
        "nodes": w["nodes"],
        "connections": w.get("connections"),
        "staticData": w.get("staticData"),
        "settings": {"executionOrder": (w.get("settings") or {}).get("executionOrder", "v1")},
    }


def main() -> None:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    w = apply_hotfix(w)
    slim = strip_for_put(w)
    if "--check" in sys.argv:
        intro = next(n for n in w["nodes"] if n["name"] == "Send Intro Video Link")
        send = next(n for n in w["nodes"] if n["name"] == "Send WhatsApp to Lead")
        print("intro has interakt:", "useInterakt" in intro["parameters"]["jsonBody"])
        print("send reads prep:", "Prepare WA Request" in send["parameters"]["jsonBody"])
        print("send has useSession:", "useSession" in send["parameters"]["jsonBody"])
        return
    sys.stdout.write(json.dumps(slim))


if __name__ == "__main__":
    main()
