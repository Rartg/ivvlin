#!/usr/bin/env python3
"""Upsert one lead directly to Zoho CRM API (standard Lead fields only)."""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_env() -> None:
    p = ROOT / ".env.local"
    if not p.is_file():
        return
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def zoho_accounts_domain() -> str:
    return os.environ.get("ZOHO_ACCOUNTS_DOMAIN", "https://accounts.zoho.in").rstrip("/")


def zoho_crm_base() -> str:
    return os.environ.get("ZOHO_CRM_API_DOMAIN", "https://www.zohoapis.in").rstrip("/") + "/crm/v2"


def zoho_access_token() -> str:
    cached = os.environ.get("ZOHO_ACCESS_TOKEN", "").strip()
    refresh = os.environ.get("ZOHO_REFRESH_TOKEN", "").strip()
    client_id = os.environ.get("ZOHO_CLIENT_ID", "").strip()
    client_secret = os.environ.get("ZOHO_CLIENT_SECRET", "").strip()
    if not refresh or not client_id or not client_secret:
        return cached
    body = urllib.parse.urlencode(
        {
            "refresh_token": refresh,
            "client_id": client_id,
            "client_secret": client_secret,
            "grant_type": "refresh_token",
        }
    )
    req = urllib.request.Request(
        f"{zoho_accounts_domain()}/oauth/v2/token",
        data=body.encode(),
        method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = json.loads(resp.read().decode())
    return str(data.get("access_token") or cached).strip()


def main() -> int:
    load_env()
    ap = argparse.ArgumentParser()
    ap.add_argument("--lead-id", default="L-TEST-001")
    ap.add_argument("--name", default="Test Lead")
    ap.add_argument("--phone", default="919999999999")
    ap.add_argument("--project", default="Riyasat Mahal")
    ap.add_argument("--source", default="WhatsApp CTWA")
    args = ap.parse_args()

    token = zoho_access_token()
    if not token:
        print("Missing Zoho OAuth credentials in .env.local", file=sys.stderr)
        return 1

    parts = args.name.split()
    last_name = parts[-1] if parts else "WhatsApp Lead"
    first_name = " ".join(parts[:-1]) if len(parts) > 1 else ""

    description = "\n".join(
        [
            "Vaani SSP test push",
            f"Lead ID: {args.lead_id}",
            f"Project: {args.project}",
            "Stage: new",
        ]
    )

    record = {
        "Last_Name": last_name,
        "Phone": args.phone,
        "Lead_Source": args.source,
        "Description": description,
    }
    if first_name:
        record["First_Name"] = first_name

    payload = {
        "data": [record],
        "duplicate_check_fields": ["Phone"],
        "trigger": ["workflow"],
    }

    req = urllib.request.Request(
        f"{zoho_crm_base()}/Leads/upsert",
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
            print(json.dumps(out, indent=2))
            row = (out.get("data") or [{}])[0]
            ok = row.get("code") in ("SUCCESS", "DUPLICATE_DATA") or row.get("status") == "success"
            return 0 if ok else 1
    except urllib.error.HTTPError as e:
        print(e.read().decode()[:1000], file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
