#!/usr/bin/env python3
"""Send corrected Vaani replies to leads who got wrong brochure/map/video responses."""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

LUXURIA_MAP = "https://maps.app.goo.gl/hXJTLmqDvYa5aTEG9"

CORRECTIONS = [
    (
        "917880245553",
        "Luxuria ka map aur location bhej do",
        (
            "Maafi chahenge — pehle wale message mein map/video sahi se nahi gaya tha.\n\n"
            "Singapore Luxuria (British Grand campaign) 📍 Gari Pipalya, Indore\n\n"
            f"🗺️ Google Maps:\n{LUXURIA_MAP}\n\n"
            "Luxuria ke liye dedicated project video jald upload ho rahi hai — "
            "tab tak site visit par location feel kar sakte hain.\n\n"
            "Hamare specialist *Dinesh* se baat karein 📞 +91 96443 27000"
        ),
    ),
    (
        "918109506456",
        "Pricing details",
        None,
    ),
    (
        "918989061010",
        "Rate?",
        None,
    ),
]


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    p = ROOT / ".env.local"
    if p.is_file():
        for line in p.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"')
    return env


def post_interakt_webhook(env: dict[str, str], *, phone: str, text: str, msg_id: str) -> int:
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


def main() -> int:
    env = load_env()
    for phone, trigger_text, _direct in CORRECTIONS:
        msg_id = f"fix-{uuid.uuid4().hex[:14]}"
        print(f"→ {phone[-4:]} trigger: {trigger_text[:40]}… wamid={msg_id}")
        try:
            status = post_interakt_webhook(env, phone=phone, text=trigger_text, msg_id=msg_id)
            print(f"  webhook HTTP {status}")
        except urllib.error.HTTPError as e:
            print(f"  webhook FAILED HTTP {e.code}: {e.read()[:200]}")
            return 1
        time.sleep(6)
    print("Done — Vaani should reply with corrected map / no-price messages.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
