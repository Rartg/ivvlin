#!/usr/bin/env python3
"""Delete follow-up activity rows duplicated by public.messages rows."""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
FOLLOWUP_TYPES = [
    "whatsapp_properties",
    "whatsapp_urgent",
    "whatsapp_social_proof",
    "whatsapp_comparison",
    "whatsapp_breakup",
]


def load_env() -> None:
    for line in (ROOT / ".env.local").read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"'))


def req(method: str, path: str, body: Any | None = None) -> Any:
    base = os.environ["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/")
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Accept": "application/json",
        "Content-Type": "application/json",
    }
    if method != "GET":
        headers["Prefer"] = "return=representation"
    data = None if body is None else json.dumps(body).encode("utf-8")
    with urllib.request.urlopen(
        urllib.request.Request(base + path, data=data, headers=headers, method=method),
        timeout=45,
    ) as r:
        raw = r.read().decode("utf-8")
        return json.loads(raw) if raw else None


def norm(text: str) -> str:
    return (
        str(text or "")
        .lower()
        .replace("\u2014", "-")
        .replace("\u2013", "-")
    )


def key(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w\u0900-\u097F]+", " ", norm(text))).strip()[:500]


def ts(value: str | None) -> float:
    if not value:
        return 0
    s = value.replace("Z", "+00:00")
    m = re.match(r"^(.*?\.)(\d{1,6})(\+\d\d:\d\d)$", s)
    if m:
      s = m.group(1) + m.group(2).ljust(6, "0") + m.group(3)
    return datetime.fromisoformat(s).timestamp()


def main() -> int:
    load_env()
    dry = "--dry-run" in sys.argv
    types = ",".join(FOLLOWUP_TYPES)
    activities = req(
        "GET",
        "/rest/v1/activities?select=id,lead_id,content,created_at,timestamp,type"
        f"&direction=eq.outbound&type=in.({types})&order=created_at.asc&limit=5000",
    ) or []

    by_lead: dict[str, list[dict[str, Any]]] = {}
    for a in activities:
        lid = str(a.get("lead_id") or "")
        if lid:
            by_lead.setdefault(lid, []).append(a)

    deleted = 0
    scanned = 0
    for lead_id, acts in by_lead.items():
        lead_rows = req("GET", f"/rest/v1/leads?lead_id=eq.{urllib.parse.quote(lead_id)}&select=id&limit=1") or []
        if not lead_rows:
            continue
        lead_uuid = str(lead_rows[0].get("id") or "")
        if not lead_uuid:
            continue
        messages = req(
            "GET",
            f"/rest/v1/messages?lead_id=eq.{urllib.parse.quote(lead_uuid)}"
            "&direction=eq.outbound&select=id,message_body,created_at,sender_type&order=created_at.asc&limit=300",
        ) or []
        msg_index = [(key(m.get("message_body") or ""), ts(m.get("created_at")), m) for m in messages]
        for a in acts:
            scanned += 1
            ak = key(a.get("content") or "")
            at = ts(a.get("timestamp") or a.get("created_at"))
            if not ak or not at:
                continue
            dup = next((m for mk, mt, m in msg_index if mk == ak and abs(mt - at) <= 120), None)
            if not dup:
                continue
            deleted += 1
            print(
                f"{'DRY ' if dry else ''}DELETE activity {a['id']} lead={lead_id} "
                f"type={a.get('type')} dup_message={dup.get('id')}"
            )
            if not dry:
                req("DELETE", f"/rest/v1/activities?id=eq.{urllib.parse.quote(str(a['id']))}")

    print(json.dumps({"scanned": scanned, "deleted": deleted, "dry_run": dry}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
