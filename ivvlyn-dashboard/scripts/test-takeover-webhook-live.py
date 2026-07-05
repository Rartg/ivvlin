#!/usr/bin/env python3
"""Safe live check for the takeover webhook.

Uses the existing test lead L-406199, sends invalid salesperson phone data so
confirmation nodes cannot send a valid WhatsApp notification, then restores the
lead fields that were touched.
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
TEST_LEAD_ID = "L-406199"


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


def supabase_get_lead(env: dict[str, str], lead_id: str) -> dict[str, Any]:
    q = urllib.parse.urlencode({"lead_id": f"eq.{lead_id}", "select": "id,lead_id,name,mode,assigned_to,takeover_at,handback_at"})
    req = urllib.request.Request(
        f"{supabase_base(env)}/rest/v1/leads?{q}",
        headers=supabase_headers(env),
    )
    with urllib.request.urlopen(req, timeout=90) as r:
        rows = json.loads(r.read())
    if not rows:
        raise SystemExit(f"FAIL: test lead not found: {lead_id}")
    return rows[0]


def supabase_patch_lead(env: dict[str, str], lead_uuid: str, patch: dict[str, Any]) -> dict[str, Any]:
    q = urllib.parse.urlencode({"id": f"eq.{lead_uuid}"})
    req = urllib.request.Request(
        f"{supabase_base(env)}/rest/v1/leads?{q}",
        data=json.dumps(patch).encode("utf-8"),
        headers=supabase_headers(env, prefer="return=representation"),
        method="PATCH",
    )
    with urllib.request.urlopen(req, timeout=90) as r:
        rows = json.loads(r.read())
    if not rows:
        raise SystemExit("FAIL: restore/update returned no lead row")
    return rows[0]


def api_get(env: dict[str, str], path: str) -> dict[str, Any]:
    req = urllib.request.Request(
        env["N8N_BASE_URL"].rstrip("/") + path,
        headers={"X-N8N-API-KEY": env["N8N_API_KEY"]},
    )
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())


def latest_execution_ids(env: dict[str, str], limit: int = 12) -> set[str]:
    wf = env["N8N_WORKFLOW_ID"]
    data = api_get(env, f"/api/v1/executions?workflowId={wf}&limit={limit}")
    return {str(e.get("id")) for e in data.get("data", [])}


def fetch_execution(env: dict[str, str], exec_id: str) -> dict[str, Any]:
    return api_get(env, f"/api/v1/executions/{exec_id}?includeData=true")


def find_execution_with_marker(env: dict[str, str], before: set[str], marker: str) -> tuple[str, dict[str, Any]]:
    deadline = time.time() + 90
    while time.time() < deadline:
        time.sleep(3)
        current = latest_execution_ids(env, limit=30)
        for exec_id in sorted(current - before, key=int, reverse=True):
            ex = fetch_execution(env, exec_id)
            if marker in json.dumps(ex, separators=(",", ":"), default=str):
                return exec_id, ex
    raise SystemExit(f"FAIL: no takeover execution found for marker {marker}")


def run_data(execution: dict[str, Any]) -> dict[str, Any]:
    return execution.get("data", {}).get("resultData", {}).get("runData", {})


def first_json(execution: dict[str, Any], node: str) -> dict[str, Any]:
    runs = run_data(execution).get(node, [])
    if not runs:
        return {}
    main = runs[0].get("data", {}).get("main", [])
    if not main or not main[0]:
        return {}
    return main[0][0].get("json") or {}


def post_takeover(env: dict[str, str], message: str, marker: str) -> tuple[int, str]:
    url = env["N8N_BASE_URL"].rstrip("/") + "/webhook/takeover-handler"
    payload = {
        "message": message,
        "from": "12345",
        "test_marker": marker,
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return r.status, r.read(1000).decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read(1000).decode("utf-8", "replace")


def assert_guarded_confirmation(execution: dict[str, Any], node: str) -> str:
    item = first_json(execution, node)
    err = str(item.get("error") or "")
    if "JSON Body" not in err and "takeover_notify_missing_sales_phone" not in err:
        raise SystemExit(f"FAIL: {node} did not stop on invalid salesperson phone: {item}")
    return err


def main() -> int:
    env = load_env()
    for key in ("N8N_BASE_URL", "N8N_API_KEY", "N8N_WORKFLOW_ID", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"):
        if not env.get(key):
            raise SystemExit(f"FAIL: missing {key} in .env.local")

    original = supabase_get_lead(env, TEST_LEAD_ID)
    restore = {
        "mode": original.get("mode"),
        "assigned_to": original.get("assigned_to"),
        "takeover_at": original.get("takeover_at"),
        "handback_at": original.get("handback_at"),
    }
    print(f"test lead {TEST_LEAD_ID} uuid={original['id']} original_mode={original.get('mode')!r}")

    try:
        take_marker = f"codex-takeover-{uuid.uuid4().hex[:10]}"
        before = latest_execution_ids(env)
        status, body = post_takeover(env, f"TAKE {TEST_LEAD_ID}", take_marker)
        print(f"POST TAKE -> HTTP {status} body={body[:80]!r}")
        if status >= 300:
            raise SystemExit("FAIL: TAKE webhook did not ack")
        take_exec_id, take_ex = find_execution_with_marker(env, before, take_marker)
        lead_after_take = supabase_get_lead(env, TEST_LEAD_ID)
        if lead_after_take.get("mode") != "human" or lead_after_take.get("assigned_to") != "12345":
            raise SystemExit(f"FAIL: TAKE did not update lead safely: {lead_after_take}")
        take_err = assert_guarded_confirmation(take_ex, "Confirm Takeover")
        print(f"  execution={take_exec_id} mode=human confirm_guard={take_err[:100]!r}")

        ai_marker = f"codex-handback-{uuid.uuid4().hex[:10]}"
        before = latest_execution_ids(env, limit=30)
        status, body = post_takeover(env, f"AI {TEST_LEAD_ID}", ai_marker)
        print(f"POST AI -> HTTP {status} body={body[:80]!r}")
        if status >= 300:
            raise SystemExit("FAIL: AI webhook did not ack")
        ai_exec_id, ai_ex = find_execution_with_marker(env, before, ai_marker)
        lead_after_ai = supabase_get_lead(env, TEST_LEAD_ID)
        if lead_after_ai.get("mode") != "ai":
            raise SystemExit(f"FAIL: AI did not update lead safely: {lead_after_ai}")
        ai_err = assert_guarded_confirmation(ai_ex, "Confirm Handback")
        print(f"  execution={ai_exec_id} mode=ai confirm_guard={ai_err[:100]!r}")
    finally:
        supabase_patch_lead(env, original["id"], restore)
        restored = supabase_get_lead(env, TEST_LEAD_ID)
        print(
            "restored lead "
            f"mode={restored.get('mode')!r} assigned_to={restored.get('assigned_to')!r}"
        )

    print("OK live takeover webhook checks")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
