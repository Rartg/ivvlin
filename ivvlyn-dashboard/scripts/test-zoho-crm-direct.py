#!/usr/bin/env python3
"""Verify Zoho direct CRM bypass wiring and shared project resolver."""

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
        ROOT.parent / ".wf-in.json",
        ROOT.parent.parent / "assets" / "Vaani.json",
    ]
    for p in candidates:
        if p.is_file():
            w = json.loads(p.read_text(encoding="utf-8"))
            break
    else:
        raise SystemExit("No workflow JSON")

    interakt = load("interakt", ROOT / "patch_interakt_integration.py")
    sync = load("sync", ROOT / "patch_sync_lead_score.py")
    gate = load("gate", ROOT / "patch_vaani_engagement_gate.py")
    zoho = load("zoho", ROOT / "patch_zoho_lead_sync.py")

    w = interakt.patch_interakt_integration(json.loads(json.dumps(w)))
    sync.patch_reply_path_connections(w)
    w = gate.patch_vaani_engagement_gate(w)
    w = zoho.patch_zoho_lead_sync(w)

    con = w["connections"]
    persist = str(con.get("Persist Lead - Supabase", {}))
    parse = str(con.get("Parse Interakt Inbound", {}))
    update = str(con.get("Update Lead - Enhanced", {}))
    visit = str(con.get("Create Site Visit Record", {}))

    assert "Prep Zoho New Lead" in persist, f"Persist must wire Prep Zoho New Lead: {persist}"
    assert "Attach Zoho Signing - Capture" not in persist
    assert "Forward Lead Capture to Zoho" not in persist

    assert "Prep Zoho Interakt CRM" in parse, f"Parse must wire Prep Zoho Interakt CRM: {parse}"
    assert "Prep Zoho Forward" not in parse
    assert "Forward to Zoho" not in parse

    assert "Prep Zoho Payload" in update, f"Update must wire Prep Zoho Payload: {update}"

    assert "Prep Zoho Site Visit" in visit, f"Site visit must wire Zoho prep: {visit}"

    upsert_chain = con.get("Zoho CRM - Upsert Lead", {}).get("main", [[]])[0]
    assert upsert_chain[0]["node"] == "Patch Lead Zoho ID"

    prep_new_js = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Prep Zoho New Lead")
    assert "zoho direct crm v18" in prep_new_js or "zoho direct crm v17" in prep_new_js
    assert "buildZohoUpsertPayload" in prep_new_js
    for node_name in [
        "Prep Zoho New Lead",
        "Prep Zoho Payload",
        "Prep Zoho Interakt CRM",
        "Prep Zoho Site Visit",
        "Prep Zoho Backfill",
        "Zoho CRM - Upsert Lead",
    ]:
        node = next((n for n in w["nodes"] if n["name"] == node_name), None)
        if node is None:
            continue
        node_js = node["parameters"]["jsCode"]
        assert "isZohoBrokerLead" in node_js, f"{node_name} must skip broker form Zoho sync"
        assert "broker_form_lead" in node_js, f"{node_name} must mark broker form Zoho sync skip"
    assert "Project_Interest" not in (ROOT / "zoho_crm_direct.js").read_text()
    assert "Description" in (ROOT / "zoho_crm_direct.js").read_text()

    prep_payload_js = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Prep Zoho Payload")
    assert "resolveProjectForZoho" in prep_payload_js

    router_js = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Vaani Engagement Router")
    assert "SSP_VAANI_MANAGE_ALL_INBOUND" in router_js
    assert "vaani_all_inbound_new" in router_js

    backfill = str(con.get("Webhook - Zoho Lead Backfill", {}))
    if "Webhook - Zoho Lead Backfill" in {n.get("name") for n in w["nodes"]}:
        assert "Prep Zoho Backfill" in backfill
        assert "Zoho Manual Backfill" not in backfill

    print("OK zoho direct CRM v18: wiring + standard fields + all-inbound gate")


if __name__ == "__main__":
    main()
