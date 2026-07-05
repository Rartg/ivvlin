#!/usr/bin/env python3
"""Safe live DB-shape check for Zoho Lead Poll.

This does not create a Zoho CRM lead and does not call the n8n schedule. It
inserts the same Supabase lead shape that the poll path now produces, verifies
the row can exist with production schema/client id, confirms no outbound message
was created for that temp lead, and deletes the row.
"""

from __future__ import annotations

import json
import time
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone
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
    with urllib.request.urlopen(req, timeout=90) as r:
        raw = r.read()
    return json.loads(raw) if raw else None


def count_outbound_for_lead(env: dict[str, str], lead_uuid: str, since_iso: str) -> int:
    q = (
        "/rest/v1/messages?"
        + urllib.parse.urlencode(
            {
                "lead_id": f"eq.{lead_uuid}",
                "direction": "eq.outbound",
                "created_at": f"gte.{since_iso}",
                "select": "id",
            }
        )
    )
    rows = rest(env, "GET", q)
    return len(rows if isinstance(rows, list) else [])


def main() -> int:
    env = load_env()
    for key in ("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"):
        if not env.get(key):
            raise SystemExit(f"FAIL: missing {key} in .env.local")

    now = datetime.now(timezone.utc)
    now_iso = now.isoformat().replace("+00:00", "Z")
    lead_id = f"ZL-CODEX-{uuid.uuid4().hex[:8].upper()}"
    zoho_id = f"CODEX-ZOHO-{uuid.uuid4().hex[:8]}"
    phone = "919990" + str(int(time.time()))[-6:]
    payload = {
        "lead_id": lead_id,
        "zoho_lead_id": zoho_id,
        "name": "Zoho Poll Test Lead",
        "phone": phone,
        "email": "",
        "primary_source": "zoho",
        "source": "zoho",
        "campaign": "Codex Zoho Poll DB Shape",
        "message": "Lead from Zoho CRM",
        "budget": "",
        "score": 25,
        "status": "new",
        "stage": "new",
        "mode": "ai",
        "dnd": False,
        "follow_up_paused": False,
        "follow_up_step": 1,
        "assigned_to": "unassigned",
        "channel": "whatsapp",
        "preferred_channel": "whatsapp",
        "communication_line": "vaani_new_number",
        "vaani_managed": True,
        "current_owner": "vaani",
        "lead_type": "fresh_inbound",
        "created_at": now_iso,
        "client_id": CLIENT_ID,
    }

    inserted = rest(env, "POST", "/rest/v1/leads", [payload], prefer="return=representation")
    row = inserted[0]
    print(f"inserted temp Zoho-poll lead {lead_id} uuid={row['id']} phone={phone}")
    try:
        fetched = rest(
            env,
            "GET",
            "/rest/v1/leads?"
            + urllib.parse.urlencode(
                {
                    "id": f"eq.{row['id']}",
                    "select": "id,lead_id,zoho_lead_id,phone,client_id,source,mode,follow_up_step,vaani_managed",
                }
            ),
        )
        if not fetched:
            raise SystemExit("FAIL: temp Zoho-poll lead not readable after insert")
        got = fetched[0]
        if got.get("phone") != phone or got.get("client_id") != CLIENT_ID or got.get("zoho_lead_id") != zoho_id:
            raise SystemExit(f"FAIL: temp Zoho-poll lead fields changed unexpectedly: {got}")
        time.sleep(2)
        outbound = count_outbound_for_lead(env, row["id"], now_iso)
        if outbound:
            raise SystemExit(f"FAIL: temp Zoho-poll DB-shape check created outbound messages: {outbound}")
        print("production schema accepted Zoho-poll lead shape; no outbound messages created")
    finally:
        rest(env, "DELETE", "/rest/v1/leads?" + urllib.parse.urlencode({"id": f"eq.{row['id']}"}))
        print(f"deleted temp Zoho-poll lead {lead_id}")

    print("OK live Zoho poll DB-shape check")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
