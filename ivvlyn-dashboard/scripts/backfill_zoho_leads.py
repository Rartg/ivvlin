#!/usr/bin/env python3
"""Send missed leads → n8n /webhook/zoho-lead-backfill → bothooks (signed in Python)."""

from __future__ import annotations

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

MISSED = [
    {"lead_id": "L-765921", "name": "Parth Singh Tomar", "phone": "916262790877", "project": "Singapore Miracle"},
    {"lead_id": "L-868878", "name": "Vivek Mishra", "phone": "918298116090", "project": "Singapore Miracle"},
    {"lead_id": "L-793861", "name": "Parth Mahajan", "phone": "916261713117", "project": "Singapore Miracle"},
    {"lead_id": "L-420572", "name": "abhishekgupta90980", "phone": "919977799799", "project": "Singapore Miracle"},
    {"lead_id": "L-940215", "name": "Shikha Dubey", "phone": "919340783266", "project": "Singapore Miracle"},
    {"lead_id": "L-890016", "name": "Prashant Maheshwari", "phone": "916260609538", "project": "Singapore Miracle"},
    {"lead_id": "L-418514", "name": "WhatsApp Lead", "phone": "917566371000", "project": "Singapore Miracle"},
]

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


def build_body(lead: dict) -> str:
    phone = "".join(c for c in str(lead.get("phone", "")) if c.isdigit())
    channel = phone[-10:] if len(phone) >= 10 else phone
    full = phone if phone.startswith("91") else f"91{channel}"
    project = lead.get("project") or "Singapore Miracle"
    name = lead.get("name") or "WhatsApp Lead"
    payload = {
        "version": "1.0",
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000000"),
        "type": "message_received",
        "data": {
            "customer": {
                "id": f"ivvlyn-backfill-{lead.get('lead_id')}",
                "channel_phone_number": full,
                "phone_number": channel,
                "country_code": "+91",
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
                "id": f"ivvlyn-bf-{lead.get('lead_id')}",
                "message": f"Interested in {project}",
                "meta_data": {"source_type": "ad"},
                "chat_message_type": "CustomerMessage",
            },
        },
    }
    return json.dumps(payload, separators=(",", ":"))


def sign(body: str, secret: str) -> str:
    digest = hmac.new(secret.encode(), body.encode(), hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def send_one(base: str, secret: str, lead: dict) -> dict:
    body_str = build_body(lead)
    payload = {
        **lead,
        "body_str": body_str,
        "interakt_signature": sign(body_str, secret),
    }
    url = base.rstrip("/") + "/webhook/zoho-lead-backfill"
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read().decode()
            out = json.loads(raw) if raw.strip() else {}
            zr = out.get("zoho_response") or out
            ok = bool(out.get("ok"))
            if not ok and isinstance(zr, dict):
                msg = str(zr.get("message", ""))
                if "duplicate" in msg.lower() or zr.get("details", {}).get("data", [{}])[0].get("code") == "DUPLICATE_DATA":
                    ok = True
            return {**lead, "ok": ok, "zoho_response": zr}
    except urllib.error.HTTPError as e:
        return {**lead, "ok": False, "error": e.read().decode()[:400]}
    except Exception as e:
        return {**lead, "ok": False, "error": str(e)}


def main() -> None:
    load_env()
    base = os.environ.get("N8N_BASE_URL", "").strip()
    secret = resolve_interakt_signing_secret()
    if not base or not secret:
        print("Need N8N_BASE_URL and INTERAKT_API_KEY (or INTERAKT_WEBHOOK_SECRET) in .env.local", file=sys.stderr)
        sys.exit(1)
    results = []
    for lead in MISSED:
        print(f"Sending {lead['lead_id']}...", flush=True)
        results.append(send_one(base, secret, lead))
        time.sleep(0.5)
    print(json.dumps(results, indent=2))
    ok = sum(1 for r in results if r.get("ok"))
    print(f"\nZoho accepted: {ok}/{len(results)}")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
