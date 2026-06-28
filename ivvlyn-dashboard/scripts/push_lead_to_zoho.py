#!/usr/bin/env python3
"""Push one Ivvlyn lead to Zoho bothooks (signed Interakt-shaped body)."""

from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from interakt_signing_secret import resolve_interakt_signing_secret

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_URL = "https://bothooks.legal251.in/lgapp/sarthakZohoCrmScript29000.php"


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


def sign(body: str, secret: str) -> str:
    return "sha256=" + hmac.new(secret.encode(), body.encode(), hashlib.sha256).hexdigest()


def build_body(*, lead_id: str, name: str, phone: str, project: str, message: str) -> str:
    digits = "".join(c for c in phone if c.isdigit())
    channel = digits[-10:] if len(digits) >= 10 else digits
    full = digits if digits.startswith("91") else f"91{channel}"
    msg = message.strip() or f"Interested in {project}"
    if project and project.lower() not in msg.lower():
        msg = f"{msg}. Interested in {project}"
    payload = {
        "version": "1.0",
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000000"),
        "type": "message_received",
        "data": {
            "customer": {
                "id": f"ivvlyn-{lead_id}",
                "channel_phone_number": channel,
                "traits": {
                    "name": name,
                    "phone": channel,
                    "whatsapp_opted_in": True,
                    "_internal_lead_source": "Whatsapp",
                    "project": project,
                    "property_interest": project,
                    "primary_project_name": project,
                    "ad_project": project,
                },
            },
            "message": {
                "id": f"ivvlyn-msg-{lead_id}",
                "message": msg,
                "meta_data": {"source_type": "ad"},
                "chat_message_type": "CustomerMessage",
            },
        },
    }
    return json.dumps(payload, separators=(",", ":"))


def main() -> int:
    load_env()
    ap = argparse.ArgumentParser()
    ap.add_argument("--lead-id", default="L-856256")
    ap.add_argument("--name", default="Sarthak")
    ap.add_argument("--phone", default="919243280164")
    ap.add_argument("--project", default="The Grand Riyasat")
    ap.add_argument(
        "--message",
        default="Interested in Riyasat Mahal, send me details #Riyasat Mahal",
    )
    args = ap.parse_args()

    secret = resolve_interakt_signing_secret(
        os.environ.get("INTERAKT_WEBHOOK_SECRET") or os.environ.get("INTERAKT_API_KEY")
    )
    url = os.environ.get("ZOHO_INTERAKT_WEBHOOK_URL", DEFAULT_URL).strip()
    if not secret:
        print("Need INTERAKT_API_KEY or INTERAKT_WEBHOOK_SECRET in .env.local", file=sys.stderr)
        return 1

    body = build_body(
        lead_id=args.lead_id,
        name=args.name,
        phone=args.phone,
        project=args.project,
        message=args.message,
    )
    req = urllib.request.Request(
        url,
        data=body.encode(),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Interakt-Signature": sign(body, secret),
            "X-Ivvlyn-Project": args.project,
            "X-Ivvlyn-Source": "ctwa_whatsapp",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode()
            print(f"HTTP {resp.status}")
            print(raw[:800])
            return 0
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code}", file=sys.stderr)
        print(e.read().decode()[:800], file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
