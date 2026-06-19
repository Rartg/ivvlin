#!/usr/bin/env python3
"""Re-trigger Vaani replies for leads that missed outbound (new unique wamid per message)."""

from __future__ import annotations

import json
import os
import time
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    p = ROOT / ".env.local"
    if p.is_file():
        for line in p.read_text().splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"')
    return env


def supabase_get(env: dict[str, str], path: str) -> list | dict:
    url = env["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/") + path
    key = env["SUPABASE_SERVICE_ROLE_KEY"]
    req = urllib.request.Request(url, headers={"apikey": key, "Authorization": f"Bearer {key}"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())


def count_outbound_since(env: dict[str, str], lead_uuid: str, since_iso: str) -> int:
    rows = supabase_get(
        env,
        f"/rest/v1/messages?lead_id=eq.{lead_uuid}&direction=eq.outbound&created_at=gte.{since_iso}&select=id",
    )
    return len(rows)


def post_interakt(env: dict[str, str], *, phone: str, text: str, msg_id: str) -> int:
    base = env.get("N8N_BASE_URL", "https://n8n.ivvlin.com").rstrip("/")
    wh = f"{base}/webhook/interakt-inbound"
    local = phone[-10:] if len(phone) > 10 else phone
    payload = {
        "type": "message_received",
        "data": {
            "customer": {
                "channel_phone_number": local,
                "traits": {"name": "WhatsApp Lead", "phone": local},
            },
            "message": {"id": msg_id, "message": text, "meta_data": {"source_type": "ad"}},
        },
    }
    req = urllib.request.Request(
        wh,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.status


CASES = [
    ("919981474433", "Mujhe LIG wale project ki bhi details chahiye"),
    ("917869616444", "Haa brochure bhej do dono projects ka"),
    ("919111865748", "Broucer aur map bhej do please"),
]


def main() -> None:
    env = load_env()
    since = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    for phone, text in CASES:
        rows = supabase_get(
            env,
            f"/rest/v1/leads?phone=eq.{phone}&select=id,lead_id,name,phone&limit=1",
        )
        if not rows:
            print(f"SKIP no lead for {phone}")
            continue
        lead = rows[0]
        lead_uuid = lead["id"]
        before = count_outbound_since(env, lead_uuid, since)
        msg_id = f"recovery-{uuid.uuid4().hex[:14]}"
        print(f"→ {lead.get('lead_id')} {phone[-4:]}: {text[:50]}… wamid={msg_id}")
        status = post_interakt(env, phone=phone, text=text, msg_id=msg_id)
        print(f"  webhook {status}")

        outbound = before
        for _ in range(30):
            time.sleep(4)
            outbound = count_outbound_since(env, lead_uuid, since)
            if outbound > before:
                print(f"  ✓ outbound sent (+{outbound - before})")
                break
        else:
            print("  ✗ no outbound within 120s")

    print("Done recovery triggers.")


if __name__ == "__main__":
    main()
