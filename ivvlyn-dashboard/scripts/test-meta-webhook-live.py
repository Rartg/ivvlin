#!/usr/bin/env python3
"""Safe live checks for the Meta webhook path.

This script only sends non-customer Meta payloads:
- invalid verification token
- non-leadgen page change
- invalid leadgen id, to prove the lead-capture forward guard blocks error payloads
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


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    p = ROOT / ".env.local"
    if p.is_file():
        for line in p.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"')
    return env


def api_get(env: dict[str, str], path: str) -> dict[str, Any]:
    url = env["N8N_BASE_URL"].rstrip("/") + path
    req = urllib.request.Request(url, headers={"X-N8N-API-KEY": env["N8N_API_KEY"]})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())


def latest_execution_ids(env: dict[str, str], limit: int = 12) -> set[str]:
    wf_id = env["N8N_WORKFLOW_ID"]
    data = api_get(env, f"/api/v1/executions?workflowId={wf_id}&limit={limit}")
    return {str(e.get("id")) for e in data.get("data", [])}


def fetch_execution(env: dict[str, str], exec_id: str) -> dict[str, Any]:
    return api_get(env, f"/api/v1/executions/{exec_id}?includeData=true")


def run_data(execution: dict[str, Any]) -> dict[str, Any]:
    return (
        execution.get("data", {})
        .get("resultData", {})
        .get("runData", {})
    )


def find_execution_with_marker(
    env: dict[str, str],
    before: set[str],
    marker: str,
    *,
    timeout_s: int = 90,
) -> tuple[str, dict[str, Any]]:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        time.sleep(3)
        current = latest_execution_ids(env, limit=30)
        for exec_id in sorted(current - before, key=int, reverse=True):
            ex = fetch_execution(env, exec_id)
            if marker in json.dumps(ex, separators=(",", ":"), default=str):
                return exec_id, ex
    raise SystemExit(f"FAIL: no Meta webhook execution found for marker {marker}")


def request_webhook(
    env: dict[str, str],
    *,
    method: str,
    query: dict[str, str] | None = None,
    body: dict[str, Any] | None = None,
) -> tuple[int, str]:
    base = env["N8N_BASE_URL"].rstrip()
    qs = urllib.parse.urlencode(query or {})
    url = f"{base}/webhook/meta-webhook" + (f"?{qs}" if qs else "")
    data = None if body is None else json.dumps(body).encode("utf-8")
    headers = {"Content-Type": "application/json"} if body is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return r.status, r.read(1000).decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read(1000).decode("utf-8", "replace")


def node_error_message(execution: dict[str, Any], node_name: str) -> str:
    runs = run_data(execution).get(node_name, [])
    if not runs:
        return ""
    err = runs[0].get("error") or {}
    return str(err.get("message") or err.get("description") or "")


def first_json(execution: dict[str, Any], node_name: str) -> dict[str, Any]:
    runs = run_data(execution).get(node_name, [])
    if not runs:
        return {}
    main = runs[0].get("data", {}).get("main", [])
    if not main or not main[0]:
        return {}
    return main[0][0].get("json") or {}


def first_item_count(execution: dict[str, Any], node_name: str) -> int:
    runs = run_data(execution).get(node_name, [])
    if not runs:
        return 0
    main = runs[0].get("data", {}).get("main", [])
    if not main:
        return 0
    return len(main[0] or [])


def main() -> int:
    env = load_env()
    for key in ("N8N_BASE_URL", "N8N_API_KEY", "N8N_WORKFLOW_ID"):
        if not env.get(key):
            raise SystemExit(f"FAIL: missing {key} in .env.local")

    before = latest_execution_ids(env)

    challenge = f"codex-meta-challenge-{uuid.uuid4().hex[:8]}"
    status, body = request_webhook(
        env,
        method="GET",
        query={
            "hub.mode": "subscribe",
            "hub.verify_token": f"codex-wrong-token-{uuid.uuid4().hex[:8]}",
            "hub.challenge": challenge,
        },
    )
    print(f"GET invalid verification -> HTTP {status} body={body[:80]!r}")
    if body.strip() == challenge:
        raise SystemExit("FAIL: invalid Meta verify token returned challenge")

    feed_marker = f"codex-meta-feed-{uuid.uuid4().hex[:10]}"
    feed_payload = {
        "object": "page",
        "entry": [
            {
                "id": "CODEx_PAGE_TEST",
                "changes": [
                    {
                        "field": "feed",
                        "value": {
                            "item": "comment",
                            "verb": "add",
                            "comment_id": feed_marker,
                        },
                    }
                ],
            }
        ],
    }
    status, body = request_webhook(env, method="POST", body=feed_payload)
    print(f"POST non-leadgen feed -> HTTP {status} body={body[:80]!r}")
    if status >= 300:
        raise SystemExit("FAIL: non-leadgen Meta POST did not ack")
    feed_exec_id, feed_ex = find_execution_with_marker(env, before, feed_marker)
    feed_nodes = set(run_data(feed_ex).keys())
    if "Forward Meta Lead Capture" in feed_nodes:
        raise SystemExit("FAIL: non-leadgen feed reached Forward Meta Lead Capture")
    print(
        f"  execution={feed_exec_id} parsed_nonleadgen_items="
        f"{first_item_count(feed_ex, 'Parse Meta POST')} forward_items=0"
    )

    before_invalid = latest_execution_ids(env, limit=30)
    leadgen_marker = f"CODEx_BAD_LEADGEN_{uuid.uuid4().hex[:10]}"
    invalid_leadgen_payload = {
        "object": "page",
        "entry": [
            {
                "id": "CODEx_PAGE_TEST",
                "changes": [
                    {
                        "field": "leadgen",
                        "value": {
                            "leadgen_id": leadgen_marker,
                            "page_id": "CODEx_PAGE_TEST",
                            "form_id": "26991139973912878",
                            "ad_id": "CODEx_AD_TEST",
                        },
                    }
                ],
            }
        ],
    }
    status, body = request_webhook(env, method="POST", body=invalid_leadgen_payload)
    print(f"POST invalid leadgen -> HTTP {status} body={body[:80]!r}")
    if status >= 300:
        raise SystemExit("FAIL: invalid leadgen Meta POST did not ack")
    leadgen_exec_id, leadgen_ex = find_execution_with_marker(env, before_invalid, leadgen_marker)
    err = node_error_message(leadgen_ex, "Forward Meta Lead Capture")
    process_json = first_json(leadgen_ex, "Process Meta Leadgen")
    forward_json = first_json(leadgen_ex, "Forward Meta Lead Capture")
    forward_error = str(forward_json.get("error") or err)
    if "error" not in process_json:
        raise SystemExit("FAIL: invalid leadgen did not produce an error-shaped Process Meta Leadgen item")
    if "JSON Body" not in forward_error and "meta_forward_" not in forward_error:
        raise SystemExit(f"FAIL: unexpected Forward Meta Lead Capture output: {forward_json}")
    print(
        f"  execution={leadgen_exec_id} process_error={str(process_json.get('error'))[:80]!r} "
        f"forward_guard={forward_error[:120]!r}"
    )

    print("OK live Meta webhook checks")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
