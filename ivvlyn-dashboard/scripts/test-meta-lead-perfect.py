#!/usr/bin/env python3
"""End-to-end Meta lead handling tests — Marina fallback, echo suppress, enrich node."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent


def load_workflow() -> dict:
    for p in (Path("/tmp/wf-live.json"), REPO / ".wf-in.json"):
        if p.is_file():
            return json.loads(p.read_text(encoding="utf-8"))
    raise SystemExit("No workflow JSON — run fetch first or use .wf-in.json")


def apply_all_patches(w: dict) -> dict:
    deploy = _load("deploy", ROOT / "deploy-natural-vaani-reply.py")
    meta = _load("meta", ROOT / "patch_meta_webhook_verify.py")
    tpl = _load("tpl", ROOT / "patch_whatsapp_templates.py")
    w = json.loads(json.dumps(w))
    deploy.patch_normalize_lead_data_context(w)
    deploy.patch_budget_matcher_project_list(w)
    enrich = _load("enrich", ROOT / "patch_persist_budget_enrich.py")
    enrich.patch_persist_budget_enrich(w)
    meta.patch_meta_webhook_verify(w)
    tpl.patch_whatsapp_templates(w)
    return w


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_budget_matcher_no_marina_for_unknown_meta(w: dict) -> None:
    bm = next(n for n in w["nodes"] if n["name"] == "Budget Matcher")["parameters"]["jsCode"]
    assert "budget matcher ctwa video v8 organic-greeting" in bm
    assert "isMetaLeadForm" in bm
    assert "meta_project_unresolved" in bm
    assert "!isMetaLeadForm" in bm


def test_welcome_unknown_meta_catalog(w: dict) -> None:
    send = next(n for n in w["nodes"] if n["name"] == "Send WhatsApp to Lead")
    body = str((send.get("parameters") or {}).get("jsonBody") or "")
    assert "ivvMetaUnknownProjectPitch" in body
    assert "'Singapore Marina').trim()" not in body


def test_enrich_lead_node(w: dict) -> None:
    names = {n.get("name") for n in w["nodes"]}
    assert "Enrich Lead - Budget Match" in names
    js = next(n for n in w["nodes"] if n["name"] == "Enrich Lead - Budget Match")["parameters"]["jsCode"]
    assert "persist budget matcher enrich" in js
    assert "meta_form:" in js
    con = w.get("connections", {})
    bm_out = [e.get("node") for e in con.get("Budget Matcher", {}).get("main", [[]])[0]]
    assert "Enrich Lead - Budget Match" in bm_out


def test_form_id_still_wins(w: dict) -> None:
    bm = next(n for n in w["nodes"] if n["name"] == "Budget Matcher")["parameters"]["jsCode"]
    assert "metaResolveProjectSlugFromFormId" in bm
    assert "26991139973912878" in bm or "metaFormMapEntry" in bm


def test_broker_suppressed_and_unresolved_present(w: dict) -> None:
    send = next(n for n in w["nodes"] if n["name"] == "Send WhatsApp to Lead")
    body = str((send.get("parameters") or {}).get("jsonBody") or "")
    assert "ivvIsBrokerLead" in body
    assert "wa_broker_meta_lead_suppressed" in body
    assert "ivvIsMetaProjectUnresolved" in body
    assert "!isBroker && !isUnresolved" in body


def run_node_tests() -> None:
    subprocess.check_call(["node", str(ROOT / "test-vaani-inbound-guards.mjs")], cwd=str(REPO))
    subprocess.check_call(["node", str(ROOT / "test-salesperson-project-match.mjs")], cwd=str(REPO))
    subprocess.check_call([sys.executable, str(ROOT / "test-meta-lead-ingest.py")], cwd=str(REPO))


def main() -> None:
    w = apply_all_patches(load_workflow())
    test_budget_matcher_no_marina_for_unknown_meta(w)
    test_welcome_unknown_meta_catalog(w)
    test_enrich_lead_node(w)
    test_form_id_still_wins(w)
    test_broker_suppressed_and_unresolved_present(w)
    run_node_tests()
    print("OK meta-lead-perfect (workflow + guards + ingest + project-match)")


if __name__ == "__main__":
    main()
