#!/usr/bin/env python3
"""Safe live DB-shape check for Human Mode Timeout.

This does not manually trigger the n8n schedule. It inserts a temporary human
lead with a 49-hour takeover age and an invalid salesperson phone, verifies the
same Supabase fetch shape the workflow uses, confirms the patched calculator
would skip it, and deletes the row.
"""

from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
CLIENT_ID = "370d4053-be24-4368-8f8b-68d8d9da4b03"


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    p = ROOT / ".env.local"
    if p.is_file():
        for line in p.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"')
    return env


def supabase_base(env: dict[str, str]) -> str:
    return (env.get("SUPABASE_URL") or env["NEXT_PUBLIC_SUPABASE_URL"]).rstrip("/")


def supabase_headers(env: dict[str, str], *, prefer: str | None = None) -> dict[str, str]:
    key = env["SUPABASE_SERVICE_ROLE_KEY"]
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    return headers


def rest(env: dict[str, str], method: str, path: str, body: Any | None = None, *, prefer: str | None = None) -> Any:
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(
        supabase_base(env) + path,
        data=data,
        headers=supabase_headers(env, prefer=prefer),
        method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            raw = r.read()
    except urllib.error.HTTPError as e:
        body_text = e.read(1000).decode("utf-8", "replace")
        raise RuntimeError(f"Supabase {method} {path} failed HTTP {e.code}: {body_text}") from e
    return json.loads(raw) if raw else None


def fetch_human_mode_leads(env: dict[str, str]) -> list[dict[str, Any]]:
    select = (
        "id,lead_id,name,phone,score,status,stage,mode,follow_up_paused,dnd,cold_locked,"
        "assigned_to,takeover_at,handback_at,updated_at,created_at"
    )
    q = (
        "/rest/v1/leads?"
        + urllib.parse.urlencode(
            {
                "mode": "eq.human",
                "follow_up_paused": "eq.false",
                "takeover_at": "not.is.null",
                "select": select,
                "order": "takeover_at.asc",
                "limit": "50",
            }
        )
    )
    rows = rest(env, "GET", q)
    return rows if isinstance(rows, list) else []


def normalize_phone(value: Any) -> str:
    digits = re.sub(r"\D", "", str(value or ""))
    if len(digits) == 10 and re.match(r"^[6-9]", digits):
        digits = "91" + digits
    return digits


def calculator_would_alert(lead: dict[str, Any], now: datetime) -> bool:
    if str(lead.get("mode") or "").lower() != "human":
        return False
    for key in ("follow_up_paused", "dnd", "cold_locked"):
        if lead.get(key) is True or str(lead.get(key) or "").lower() == "true":
            return False
    if str(lead.get("status") or "").lower() in {"closed", "lost"}:
        return False
    takeover_raw = lead.get("takeover_at")
    if not takeover_raw:
        return False
    takeover = datetime.fromisoformat(str(takeover_raw).replace("Z", "+00:00"))
    hours = (now - takeover).total_seconds() / 3600
    if hours < 48 or hours >= 54:
        return False
    salesperson = normalize_phone(lead.get("assigned_to") or lead.get("salesperson_phone"))
    return bool(re.match(r"^91[6-9]\d{9}$", salesperson))


def main() -> int:
    env = load_env()
    for key in ("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"):
        if not env.get(key):
            raise SystemExit(f"FAIL: missing {key} in .env.local")

    now = datetime.now(timezone.utc)
    lead_id = f"HT-{uuid.uuid4().hex[:10].upper()}"
    phone = "919990" + str(int(time.time()))[-6:]
    takeover_at = (now - timedelta(hours=49)).isoformat().replace("+00:00", "Z")
    payload = {
        "lead_id": lead_id,
        "client_id": CLIENT_ID,
        "name": "Human Timeout Test Lead",
        "phone": phone,
        "score": 25,
        "status": "warm",
        "stage": "new",
        "mode": "human",
        "follow_up_paused": False,
        "dnd": False,
        "assigned_to": "12345",
        "takeover_at": takeover_at,
        "created_at": now.isoformat().replace("+00:00", "Z"),
    }

    inserted = rest(env, "POST", "/rest/v1/leads", [payload], prefer="return=representation")
    row = inserted[0]
    print(f"inserted temp lead {lead_id} uuid={row['id']} takeover_at={takeover_at}")
    try:
        rows = fetch_human_mode_leads(env)
        hit = next((r for r in rows if r.get("lead_id") == lead_id), None)
        if not hit:
            raise SystemExit("FAIL: live human-timeout fetch did not return temp lead")
        if calculator_would_alert(hit, now):
            raise SystemExit("FAIL: patched calculator would alert invalid salesperson phone")
        print("live fetch returned temp lead; calculator skip confirmed for invalid salesperson phone")
    finally:
        q = "/rest/v1/leads?" + urllib.parse.urlencode({"id": f"eq.{row['id']}"})
        rest(env, "DELETE", q)
        print(f"deleted temp lead {lead_id}")

    print("OK live human-timeout DB-shape check")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
