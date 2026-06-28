#!/usr/bin/env python3
"""Backfill CTWA leads that missed Zoho (bothooks) after signature failures."""

from __future__ import annotations

import importlib.util
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent

EXTRA = [
    {
        "lead_id": "L-706459",
        "name": "Harshit Divekar Ji",
        "phone": "916265447844",
        "project": "The Grand Riyasat",
        "message": "Interested in Riyasat Mahal, send me details #Riyasat Mahal",
    },
]


def load_env() -> None:
    p = REPO / ".env.local"
    if not p.is_file():
        return
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def load_push_module():
    spec = importlib.util.spec_from_file_location("push_zoho", ROOT / "push_lead_to_zoho.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def fetch_recent_ctwa_leads(client_id: str, limit: int = 30) -> list[dict]:
    url = os.environ["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    headers = {"apikey": key, "Authorization": f"Bearer {key}"}
    q = (
        f"{url}/rest/v1/leads?select=lead_id,name,phone,primary_project_name,property_interest,message,created_at"
        f"&client_id=eq.{client_id}"
        f"&or=(primary_source.eq.ctwa_whatsapp,source.eq.ctwa_whatsapp)"
        f"&order=created_at.desc"
        f"&limit={limit}"
    )
    req = urllib.request.Request(q, headers=headers)
    with urllib.request.urlopen(req, timeout=30) as resp:
        rows = json.loads(resp.read().decode())
    out: list[dict] = []
    seen: set[str] = set()
    for row in rows:
        lid = str(row.get("lead_id") or "")
        if not lid or lid in seen:
            continue
        seen.add(lid)
        phone = "".join(c for c in str(row.get("phone") or "") if c.isdigit())
        project = (
            str(row.get("primary_project_name") or row.get("property_interest") or "").strip()
            or "Singapore Miracle"
        )
        msg = str(row.get("message") or f"Interested in {project}").strip()
        out.append(
            {
                "lead_id": lid,
                "name": str(row.get("name") or "WhatsApp Lead"),
                "phone": phone,
                "project": project,
                "message": msg,
            }
        )
    return out


def push_one(push_mod, lead: dict) -> dict:
    secret_mod = importlib.util.spec_from_file_location(
        "secret", ROOT / "interakt_signing_secret.py"
    )
    assert secret_mod and secret_mod.loader
    sec = importlib.util.module_from_spec(secret_mod)
    secret_mod.loader.exec_module(sec)
    secret = sec.resolve_interakt_signing_secret()
    if not secret:
        return {**lead, "ok": False, "error": "no_signing_secret"}

    body = push_mod.build_body(
        lead_id=lead["lead_id"],
        name=lead["name"],
        phone=lead["phone"],
        project=lead["project"],
        message=lead["message"],
    )
    base = os.environ.get("N8N_BASE_URL", "").strip().rstrip("/")
    if not base:
        return {**lead, "ok": False, "error": "missing_N8N_BASE_URL"}
    payload = {
        **lead,
        "body_str": body,
        "interakt_signature": push_mod.sign(body, secret),
    }
    url = base + "/webhook/zoho-lead-backfill"
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        method="POST",
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read().decode()
            out = json.loads(raw) if raw.strip() else {}
            zr = out.get("zoho_response") or out
            ok = bool(out.get("ok"))
            if not ok and isinstance(zr, dict):
                msg = str(zr.get("message", ""))
                if "duplicate" in msg.lower():
                    ok = True
                if zr.get("details", {}).get("data", [{}])[0].get("code") == "DUPLICATE_DATA":
                    ok = True
            if isinstance(zr, dict) and zr.get("message") == "Invalid webhook signature":
                ok = False
            return {**lead, "ok": ok, "zoho_response": zr}
    except urllib.error.HTTPError as e:
        return {**lead, "ok": False, "error": e.read().decode()[:400]}
    except Exception as e:
        return {**lead, "ok": False, "error": str(e)}


def main() -> int:
    load_env()
    push_mod = load_push_module()
    client_id = os.environ.get("SSP_CLIENT_ID", "370d4053-be24-4368-8f8b-68d8d9da4b03")

    leads: list[dict] = []
    seen: set[str] = set()
    for lead in EXTRA:
        lid = lead["lead_id"]
        if lid in seen:
            continue
        seen.add(lid)
        leads.append(lead)
    if os.environ.get("BACKFILL_ALL_CTWA") == "1":
        for lead in fetch_recent_ctwa_leads(client_id):
            lid = lead["lead_id"]
            if lid in seen:
                continue
            seen.add(lid)
            leads.append(lead)

    results = []
    for lead in leads:
        print(f"Pushing {lead['lead_id']} ({lead['project']})...", flush=True)
        results.append(push_one(push_mod, lead))
        time.sleep(0.4)

    print(json.dumps(results, indent=2))
    ok = sum(1 for r in results if r.get("ok"))
    print(f"\nZoho accepted: {ok}/{len(results)}")
    return 0 if ok == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
