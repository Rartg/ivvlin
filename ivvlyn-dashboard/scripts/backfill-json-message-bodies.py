#!/usr/bin/env python3
"""Backfill leaked provider/template JSON in public.messages.message_body."""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]


def load_env() -> None:
    for line in (ROOT / ".env.local").read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"'))


def strip_json_fence(raw: str) -> str:
    t = str(raw or "").strip()
    m0 = re.match(r"^([\s\S]*?)\s*```(?:json)?\s*[{[][\s\S]*?[}\]]\s*```\s*$", t, re.I)
    if m0 and m0.group(1).strip():
        return m0.group(1).strip()
    m = re.match(r"^```(?:json)?\s*([\s\S]*?)\s*```$", t, re.I)
    if m:
        return m.group(1).strip()
    if not t.startswith(("{", "[")) and re.search(r"[{\[]", t):
        m2 = re.search(r"(\{[\s\S]*\}|\[[\s\S]*\])", t)
        if m2:
            return m2.group(1).strip()
    return t


def looks_like_token(text: str) -> bool:
    t = text.strip()
    return len(t) > 80 and "." in t and bool(re.match(r"^[A-Za-z0-9._-]+$", t))


def strings(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [s for s in (str(v or "").strip() for v in value) if s and not looks_like_token(s)]


def format_followup_template(name: str, params: list[str]) -> str:
    p = [str(x or "").strip() for x in params]
    if name == "ssp_followup_properties":
        return (
            f"Hi {p[0] if len(p) > 0 and p[0] else 'there'},\n\n"
            f"Hope you are doing well. {p[1] if len(p) > 1 else ''}\n\n"
            "Would you like to schedule a site visit this weekend? Reply YES and we will confirm a slot.\n\n"
            "- Vaani, Sarthak Singapore Group"
        ).strip()
    if name == "ssp_followup_urgent":
        return (
            f"Hi {p[0] if len(p) > 0 and p[0] else 'there'},\n\n"
            f"Quick update on {p[1] if len(p) > 1 and p[1] else 'our project'}: {p[2] if len(p) > 2 else ''}\n\n"
            "Reply to block a visit slot before units move.\n\n"
            "- Vaani"
        ).strip()
    if name == "ssp_followup_social":
        return (
            f"Hi {p[0] if len(p) > 0 and p[0] else 'there'},\n\n"
            f"Wanted to share a quick success story: {p[1] if len(p) > 1 else ''}\n\n"
            "Happy to arrange a private showing if you are interested.\n\n"
            "- Vaani"
        ).strip()
    if name == "ssp_followup_comparison":
        return (
            f"Hi {p[0] if len(p) > 0 and p[0] else 'there'},\n\n"
            f"{p[1] if len(p) > 1 else ''}\n\n"
            "Reply for a site visit or call when ready.\n\n"
            "- Vaani, Sarthak Singapore Group"
        ).strip()
    if name == "ssp_followup_breakup":
        return (
            f"Hi {p[0] if len(p) > 0 and p[0] else 'there'},\n\n"
            f"No pressure at all - I understand you may be busy. {p[1] if len(p) > 1 else ''}\n\n"
            f"Whenever you are ready to explore {p[2] if len(p) > 2 and p[2] else 'Indore'}, we are here. Wishing you the best.\n\n"
            "- Vaani"
        ).strip()
    return " - ".join(p).strip()


def display_text(raw: str) -> str:
    t = strip_json_fence(raw)
    if not t.startswith(("{", "[{")):
        return str(raw or "").strip()
    try:
        parsed = json.loads(t)
    except Exception:
        return str(raw or "").strip()

    if isinstance(parsed, dict):
        data = parsed.get("data")
        if isinstance(data, dict) and isinstance(data.get("message"), str) and data["message"].strip():
            return data["message"].strip()
        text = parsed.get("text")
        if isinstance(text, dict) and isinstance(text.get("body"), str) and text["body"].strip():
            return text["body"].strip()
        template = parsed.get("template")
        if isinstance(template, dict):
            vals = strings(template.get("bodyValues"))
            name = str(template.get("name") or "")
            if vals:
                return format_followup_template(name, vals) if name else " - ".join(vals)
        vals = strings(parsed.get("params"))
        session_text = str(parsed.get("session_text") or "").strip()
        if session_text:
            return session_text
        if len(vals) == 2:
            return format_followup_template("ssp_followup_properties", vals)
        if len(vals) == 3:
            return format_followup_template("ssp_followup_urgent", vals)
        if vals:
            return " - ".join(vals)

    if isinstance(parsed, list):
        parts: list[str] = []
        for comp in parsed:
            if not isinstance(comp, dict):
                continue
            if comp.get("type") == "body" and isinstance(comp.get("parameters"), list):
                vals = [
                    str(p.get("text") or "").strip()
                    for p in comp["parameters"]
                    if isinstance(p, dict) and p.get("type") == "text" and str(p.get("text") or "").strip()
                ]
                vals = [v for v in vals if not looks_like_token(v)]
                if vals:
                    parts.append(" - ".join(vals))
            if comp.get("type") == "button" and comp.get("sub_type") == "url":
                parts.append("[More Info]")
        if parts:
            return "\n".join(parts)
    return str(raw or "").strip()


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


def backfill_table(*, table: str, id_col: str, text_col: str, extra_filter: str, dry: bool) -> tuple[int, int]:
    updated = 0
    scanned = 0
    offset = 0
    page = 1000
    while True:
        path = (
            f"/rest/v1/{table}?select={id_col},{text_col},created_at"
            f"{extra_filter}"
            f"&or=({text_col}.ilike.%7B%25,{text_col}.ilike.%60%60%60json%25,{text_col}.ilike.%25%60%60%60json%25,{text_col}.ilike.%25%22params%22%25,{text_col}.ilike.%25%22template%22%25,{text_col}.ilike.%25%22bodyValues%22%25)"
            f"&order=created_at.asc&limit={page}&offset={offset}"
        )
        rows = req("GET", path) or []
        if not rows:
            break
        for row in rows:
            scanned += 1
            old = str(row.get(text_col) or "").strip()
            new = display_text(old).strip()
            if not new or new == old or new.startswith(("{", "```json")):
                continue
            updated += 1
            print(f"{'DRY ' if dry else ''}UPDATE {table} {row[id_col]} {row.get('created_at')} {old[:60]!r} -> {new[:80]!r}")
            if not dry:
                row_id = urllib.parse.quote(str(row[id_col]))
                req("PATCH", f"/rest/v1/{table}?{id_col}=eq.{row_id}", {text_col: new})
        offset += page
    return scanned, updated


def main() -> int:
    load_env()
    dry = "--dry-run" in sys.argv
    msg_scanned, msg_updated = backfill_table(
        table="messages",
        id_col="id",
        text_col="message_body",
        extra_filter="&direction=eq.outbound",
        dry=dry,
    )
    act_scanned, act_updated = backfill_table(
        table="activities",
        id_col="id",
        text_col="content",
        extra_filter="&direction=eq.outbound",
        dry=dry,
    )
    print(json.dumps({
        "messages": {"scanned": msg_scanned, "updated": msg_updated},
        "activities": {"scanned": act_scanned, "updated": act_updated},
        "dry_run": dry,
    }, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
