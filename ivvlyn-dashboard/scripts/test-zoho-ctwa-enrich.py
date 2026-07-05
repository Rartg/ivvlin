#!/usr/bin/env python3
"""CTWA → Zoho: project resolve + body enrich + re-sign (comprehensive)."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import tempfile
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent


def _run_node(mode: str) -> None:
    subprocess.check_call(
        ["node", str(ROOT / "test-zoho-ctwa-enrich.mjs"), mode],
        cwd=ROOT,
    )


def test_patch_workflow() -> None:
    interakt_spec = importlib.util.spec_from_file_location(
        "interakt", ROOT / "patch_interakt_integration.py"
    )
    assert interakt_spec and interakt_spec.loader
    interakt = importlib.util.module_from_spec(interakt_spec)
    interakt_spec.loader.exec_module(interakt)

    spec = importlib.util.spec_from_file_location("zoho", ROOT / "patch_zoho_lead_sync.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    wf_path = REPO.parent / "assets" / "Vaani.json"
    if not wf_path.is_file():
        wf_path = REPO / ".wf-in.json"
    assert wf_path.is_file(), "workflow JSON missing"

    w = json.loads(wf_path.read_text(encoding="utf-8"))
    w = interakt.patch_interakt_integration(w)
    w = mod.patch_zoho_lead_sync(w)

    prep_js = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Prep Zoho Forward")
    fwd_js = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Forward to Zoho")

    assert interakt.ZOHO_MARKER in prep_js or mod.MARKER in prep_js
    if interakt.ZOHO_MARKER in prep_js:
        assert "resolveCtwaProjectDisplay" in prep_js
        assert "ivvlyn_project" in prep_js
        assert "Interakt-Signature" in fwd_js
        assert "X-Ivvlyn-Project" in fwd_js
    else:
        assert "enrichInteraktBodyForZoho" in prep_js
        assert "zoho_body_enriched" in prep_js
        assert "signInteraktBody" in fwd_js
        assert "zoho_body_enriched" in fwd_js
    fwd_cap = next(
        (n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Forward Lead Capture to Zoho"),
        "",
    )
    if fwd_cap:
        assert "ctwa_uses_interakt_forward" not in fwd_cap
        assert "bothooks_ctwa_persist_fallback" in fwd_cap


def test_deploy_patch_chain() -> None:
    wf_path = REPO.parent / "assets" / "Vaani.json"
    if not wf_path.is_file():
        return
    w = json.loads(wf_path.read_text(encoding="utf-8"))

    deploy_spec = importlib.util.spec_from_file_location(
        "deploy", ROOT / "deploy-natural-vaani-reply.py"
    )
    assert deploy_spec and deploy_spec.loader
    deploy = importlib.util.module_from_spec(deploy_spec)
    deploy_spec.loader.exec_module(deploy)

    w = deploy._patch_interakt_integration(w)
    w = deploy._patch_zoho_lead_sync(w)

    prep_js = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Prep Zoho Forward")
    assert (
        "v16 project-names-built-body" in prep_js
        or "v15 pre-signed-backfill" in prep_js
        or "v14 interakt-secret-from-apikey" in prep_js
        or "v13 raw-forward-fallback" in prep_js
        or "v12 manual-backfill-self-sign" in prep_js
        or "v11 ctwa-persist-fallback" in prep_js
        or "v10 ctwa-body-enrich" in prep_js
        or "zoho webhook-only" in prep_js
    )


def test_n8n_node_js_syntax() -> None:
    """Compile exact patched n8n Code node bodies (catches duplicate symbols / syntax errors)."""
    interakt_spec = importlib.util.spec_from_file_location(
        "interakt", ROOT / "patch_interakt_integration.py"
    )
    zoho_spec = importlib.util.spec_from_file_location("zoho", ROOT / "patch_zoho_lead_sync.py")
    assert interakt_spec and interakt_spec.loader and zoho_spec and zoho_spec.loader
    interakt = importlib.util.module_from_spec(interakt_spec)
    zoho = importlib.util.module_from_spec(zoho_spec)
    interakt_spec.loader.exec_module(interakt)
    zoho_spec.loader.exec_module(zoho)

    wf_path = REPO.parent / "assets" / "Vaani.json"
    if not wf_path.is_file():
        return
    w = json.loads(wf_path.read_text(encoding="utf-8"))
    w = interakt.patch_interakt_integration(w)
    w = zoho.patch_zoho_lead_sync(w)
    prep_js = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Prep Zoho Forward")
    fwd_js = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Forward to Zoho")

    with tempfile.TemporaryDirectory() as td:
        prep_path = Path(td) / "prep.js"
        fwd_path = Path(td) / "fwd.js"
        prep_path.write_text(prep_js, encoding="utf-8")
        fwd_path.write_text(fwd_js, encoding="utf-8")
        subprocess.check_call(
            [
                "node",
                "-e",
                f"""
const fs = require('fs');
new Function(fs.readFileSync({json.dumps(str(prep_path))}, 'utf8') + '\\nreturn 1;');
console.log('OK prep zoho syntax');
""",
            ],
            cwd=ROOT,
        )
    # Forward node uses top-level await in older enrich mode; current webhook-only
    # mode forwards a signed/raw payload prepared upstream.
    if "zoho webhook-only" in fwd_js:
        assert "Interakt-Signature" in fwd_js
        assert "X-Ivvlyn-Project" in fwd_js
    else:
        assert "await signInteraktBody" in fwd_js
        assert "zoho_body_enriched" in fwd_js


def main() -> int:
    for i in range(3):
        print(f"--- pass {i + 1}/3 ---")
        _run_node("syntax")
        _run_node("pipeline")
        test_patch_workflow()
        test_deploy_patch_chain()
        test_n8n_node_js_syntax()

    print("OK zoho ctwa enrich (3x pipeline + patch validation)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
