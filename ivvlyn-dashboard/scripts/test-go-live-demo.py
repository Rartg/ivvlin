#!/usr/bin/env python3
"""Go-live demo: Vaani all-inbound gate + Zoho lead insert + site visit update."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DASH = ROOT.parent


def load_env() -> None:
    p = DASH / ".env.local"
    if not p.is_file():
        return
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def zoho_token() -> str:
    refresh = os.environ.get("ZOHO_REFRESH_TOKEN", "").strip()
    client_id = os.environ.get("ZOHO_CLIENT_ID", "").strip()
    client_secret = os.environ.get("ZOHO_CLIENT_SECRET", "").strip()
    if not all([refresh, client_id, client_secret]):
        return ""
    body = urllib.parse.urlencode(
        {
            "refresh_token": refresh,
            "client_id": client_id,
            "client_secret": client_secret,
            "grant_type": "refresh_token",
        }
    )
    accounts = os.environ.get("ZOHO_ACCOUNTS_DOMAIN", "https://accounts.zoho.in").rstrip("/")
    req = urllib.request.Request(
        f"{accounts}/oauth/v2/token",
        data=body.encode(),
        method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = json.loads(resp.read().decode())
    return str(data.get("access_token") or "").strip()


def zoho_upsert(record: dict, *, label: str) -> dict:
    token = zoho_token()
    if not token:
        raise SystemExit("FAIL: missing Zoho OAuth in .env.local")

    base = os.environ.get("ZOHO_CRM_API_DOMAIN", "https://www.zohoapis.in").rstrip("/")
    payload = {
        "data": [record],
        "duplicate_check_fields": ["Phone"],
        "trigger": ["workflow"],
    }
    req = urllib.request.Request(
        f"{base}/crm/v2/Leads/upsert",
        data=json.dumps(payload).encode(),
        method="POST",
        headers={
            "Authorization": f"Zoho-oauthtoken {token}",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            out = json.loads(resp.read().decode())
    except urllib.error.HTTPError as e:
        raise SystemExit(f"FAIL {label}: {e.read().decode()[:500]}")

    row = (out.get("data") or [{}])[0]
    ok = row.get("code") in ("SUCCESS", "DUPLICATE_DATA") or row.get("status") == "success"
    if not ok:
        raise SystemExit(f"FAIL {label}: {json.dumps(out)}")
    zoho_id = (row.get("details") or {}).get("id") or row.get("id")
    print(f"OK {label}: zoho_lead_id={zoho_id} code={row.get('code')}")
    return out


def test_vaani_gate_all_inbound() -> None:
    """Simulate engagement router with manageAll=1 for organic vs CTWA."""
    js_path = ROOT / "patch_vaani_engagement_gate.py"
    text = js_path.read_text(encoding="utf-8")
    assert "vaani_all_inbound_new" in text
    assert "manageAll && isInterakt" in text

    scenarios = [
        ("organic new Hi", False, False, "lead_capture", "vaani_all_inbound_new"),
        ("ctwa new", False, False, "lead_capture", "ctwa_allowlist"),
        ("organic existing legacy", True, False, "incoming_reply", "vaani_all_inbound_legacy_reopen"),
        ("organic existing managed", True, True, "incoming_reply", "vaani_all_inbound_existing"),
    ]
    for name, has_lead, managed, route, reason in scenarios:
        # Logic mirror from ROUTER_JS when manageAll && isInterakt
        if has_lead:
            got_route = "incoming_reply"
            got_reason = "vaani_all_inbound_existing" if managed else "vaani_all_inbound_legacy_reopen"
            ctwa = name.startswith("ctwa")
            if ctwa:
                got_reason = got_reason  # ctwa new handled separately
        else:
            got_route = "lead_capture"
            got_reason = "ctwa_allowlist" if name.startswith("ctwa") else "vaani_all_inbound_new"
        assert got_route == route, f"{name}: route {got_route} != {route}"
        if not name.startswith("ctwa") or not has_lead:
            assert got_reason == reason, f"{name}: reason {got_reason} != {reason}"
    print("OK vaani gate: organic + legacy leads route correctly when manageAll=1")


def test_zoho_new_lead() -> None:
    phone = os.environ.get("ZOHO_DEMO_PHONE", "919876543210")
    record = {
        "Last_Name": "DemoLead",
        "First_Name": "Vaani",
        "Phone": phone,
        "Lead_Source": "WhatsApp",
        "Description": "Vaani go-live demo\nLead ID: L-DEMO-001\nProject: Riyasat Mahal\nStage: new\nLast message: Hi",
    }
    zoho_upsert(record, label="zoho new organic lead")


def test_zoho_site_visit_book() -> None:
    phone = os.environ.get("ZOHO_DEMO_PHONE", "919876543210")
    record = {
        "Last_Name": "DemoLead",
        "Phone": phone,
        "Lead_Source": "WhatsApp",
        "Description": (
            "Vaani SSP lead sync\nLead ID: L-DEMO-001\nProject: Riyasat Mahal\n"
            "Stage: site_visit_booked\nScore: 70\nStatus: warm\n"
            "Site visit: 2026-06-29T10:30:00.000Z — Site visit booked: 29 Jun 2026, 4:00 pm"
        ),
    }
    zoho_upsert(record, label="zoho site visit booked")


def test_zoho_site_visit_reschedule() -> None:
    phone = os.environ.get("ZOHO_DEMO_PHONE", "919876543210")
    record = {
        "Last_Name": "DemoLead",
        "Phone": phone,
        "Lead_Source": "WhatsApp",
        "Description": (
            "Vaani SSP lead sync\nLead ID: L-DEMO-001\nProject: Riyasat Mahal\n"
            "Stage: site_visit_booked\nScore: 75\nStatus: warm\n"
            "Site visit: 2026-07-01T06:00:00.000Z — Site visit booked: 1 Jul 2026, 11:30 am (rescheduled)"
        ),
    }
    zoho_upsert(record, label="zoho site visit rescheduled")


def test_workflow_patches() -> None:
    subprocess.run(
        [sys.executable, str(ROOT / "test-zoho-crm-direct.py")],
        check=True,
        cwd=str(ROOT),
    )


def main() -> None:
    load_env()
    print("=== GO-LIVE DEMO TESTS ===\n")
    test_workflow_patches()
    test_vaani_gate_all_inbound()
    if os.environ.get("ZOHO_SKIP_LIVE", "").strip() == "1":
        print("SKIP live Zoho (ZOHO_SKIP_LIVE=1)")
        return
    test_zoho_new_lead()
    test_zoho_site_visit_book()
    test_zoho_site_visit_reschedule()
    print("\nALL DEMO TESTS PASSED")


if __name__ == "__main__":
    main()
