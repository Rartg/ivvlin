#!/usr/bin/env python3
"""Live CTWA re-engagement test for a specific lead phone (n8n Interakt webhook)."""

from __future__ import annotations

import json
import os
import time
import urllib.request
import uuid
from pathlib import Path


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    p = Path(__file__).resolve().parent.parent / ".env.local"
    if p.is_file():
        for line in p.read_text().splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"')
    return env


def supabase_count_outbound(env: dict[str, str], lead_uuid: str, since_iso: str) -> int:
    url = env["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/")
    key = env["SUPABASE_SERVICE_ROLE_KEY"]
    q = (
        f"{url}/rest/v1/messages?lead_id=eq.{lead_uuid}"
        f"&direction=eq.outbound&created_at=gte.{since_iso}"
        "&select=id"
    )
    req = urllib.request.Request(
        q,
        headers={"apikey": key, "Authorization": f"Bearer {key}"},
    )
    with urllib.request.urlopen(req) as r:
        rows = json.loads(r.read())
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
            "message": {
                "id": msg_id,
                "message": text,
                "meta_data": {"source_type": "ad"},
            },
        },
    }
    req = urllib.request.Request(
        wh,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=90) as r:
        return r.status


def main() -> None:
    env = load_env()
    lead_uuid = os.environ.get("TEST_LEAD_UUID", "a19a16b9-13e0-4f7d-8e30-ea308404994e")
    phone = os.environ.get("TEST_LEAD_PHONE", "9199909990001")
    since = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    before = supabase_count_outbound(env, lead_uuid, since)
    msg_id = f"test-ctwa-{uuid.uuid4().hex[:12]}"
    text = "Interested in Miracle, send me details #miracle"

    print(f"posting CTWA test wamid={msg_id} phone={phone[-4:]}")
    status = post_interakt(env, phone=phone, text=text, msg_id=msg_id)
    print(f"webhook status={status}")

    outbound = before
    for _ in range(24):
        time.sleep(5)
        outbound = supabase_count_outbound(env, lead_uuid, since)
        if outbound > before:
            break
    print(f"outbound delta={outbound - before} (before={before})")
    if outbound <= before:
        raise SystemExit("FAIL: no outbound after CTWA re-engagement test")

    dup_status = post_interakt(env, phone=phone, text=text, msg_id=msg_id)
    print(f"duplicate webhook status={dup_status}")
    time.sleep(8)
    after_dup = supabase_count_outbound(env, lead_uuid, since)
    if after_dup > outbound:
        raise SystemExit(f"FAIL: duplicate outbound sent ({after_dup - outbound} extra)")
    print("OK live CTWA test: one reply, duplicate blocked")


if __name__ == "__main__":
    main()
