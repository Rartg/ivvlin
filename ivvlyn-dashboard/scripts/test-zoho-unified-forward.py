#!/usr/bin/env python3
"""Verify Zoho webhook wiring: CTWA yes, meta leadgen Vaani-only."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main() -> None:
    candidates = [
        ROOT.parent.parent / "assets" / "Vaani.json",
        ROOT.parent / ".wf-in.json",
    ]
    for p in candidates:
        if p.is_file():
            w = json.loads(p.read_text(encoding="utf-8"))
            break
    else:
        raise SystemExit("No workflow JSON")
    interakt = load("interakt", ROOT / "patch_interakt_integration.py")
    meta = load("meta", ROOT / "patch_meta_webhook_verify.py")
    zoho = load("zoho", ROOT / "patch_zoho_lead_sync.py")

    w = interakt.patch_interakt_integration(json.loads(json.dumps(w)))
    w = meta.patch_meta_webhook_verify(w)
    w = zoho.patch_zoho_lead_sync(w)

    con = w["connections"]
    assert "Prep Zoho Forward" in str(con.get("Parse Interakt Inbound", {}))
    assert "Attach Zoho Signing - Capture" in str(con.get("Persist Lead - Supabase", {}))

    meta_proc = str(con.get("Process Meta Leadgen", {}))
    assert "Forward Meta Lead Capture" in meta_proc
    assert "Forward Meta Leadgen to Zoho" not in meta_proc
    assert "Attach Zoho Signing - Leadgen" not in meta_proc

    cap_js = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Forward Lead Capture to Zoho")
    assert "meta_uses_leadgen_forward" in cap_js

    print("OK zoho: CTWA→bothooks, meta leadgen→Vaani only")


if __name__ == "__main__":
    main()
