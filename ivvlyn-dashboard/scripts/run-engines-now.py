#!/usr/bin/env python3
"""Trigger follow-up + visit engines via n8n webhooks and report merge/send counts."""

from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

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


def api_get(env: dict[str, str], path: str) -> dict:
    url = env["N8N_BASE_URL"].rstrip("/") + path
    req = urllib.request.Request(url, headers={"X-N8N-API-KEY": env["N8N_API_KEY"]})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())


def post_webhook(env: dict[str, str], path: str) -> tuple[int, str]:
    url = env["N8N_BASE_URL"].rstrip("/") + f"/webhook/{path}"
    req = urllib.request.Request(
        url,
        data=b"{}",
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read(500).decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read(500).decode("utf-8", "replace")


def latest_execution_ids(env: dict[str, str], wf_id: str, limit: int = 8) -> set[str]:
    data = api_get(env, f"/api/v1/executions?workflowId={wf_id}&limit={limit}")
    return {str(e.get("id")) for e in data.get("data", [])}


def analyze_execution(env: dict[str, str], exec_id: str, label: str) -> None:
    data = api_get(env, f"/api/v1/executions/{exec_id}?includeData=true")
    rd = data.get("data", {}).get("resultData", {})
    run = rd.get("runData", {})
    print(f"\n=== {label} execution {exec_id} ({data.get('status')}) last={rd.get('lastNodeExecuted')}")

    watch = (
        "Read Leads",
        "Smart Action",
        "Merge Client",
        "Merge Visit",
        "Route By",
        "Visit Action",
        "Filter - Remove",
        "Send WhatsApp",
        "Claude",
        "Mark Visit",
        "NoOp",
        "WA Enabled",
    )
    for node in sorted(run.keys()):
        if not any(w in node for w in watch):
            continue
        r = run[node][0]
        items = r.get("data", {}).get("main", [[]])[0]
        err = r.get("error")
        line = f"  {node}: {len(items)} items"
        if items:
            j = items[0].get("json", {})
            if "action_needed" in j:
                line += f" (sample action={j.get('action_needed')})"
            if "action" in j:
                line += f" (sample action={j.get('action')})"
        if err:
            line += f" ERR={err.get('message', '')[:100]}"
        print(line)

    merge_client = run.get("Merge Client Into Lead", [{}])[0].get("data", {}).get("main", [[]])[0]
    merge_visit = run.get("Merge Visit Client", [{}])[0].get("data", {}).get("main", [[]])[0]
    sends = sum(
        len(run[n][0].get("data", {}).get("main", [[]])[0])
        for n in run
        if n.startswith("Send WhatsApp")
    )
    if merge_client:
        print(f"  >>> Merge Client Into Lead count: {len(merge_client)}")
    if merge_visit:
        print(f"  >>> Merge Visit Client count: {len(merge_visit)}")
    if sends:
        print(f"  >>> Send WhatsApp nodes total items: {sends}")


def main() -> int:
    env = load_env()
    wf_id = env.get("N8N_WORKFLOW_ID", "KJ7xHvkYnMtJ9EKe")
    before = latest_execution_ids(env, wf_id)

    for path, label in (
        ("run-followup-engine", "Follow-up engine"),
        ("run-visit-engine", "Visit engine"),
    ):
        code, body = post_webhook(env, path)
        print(f"POST /webhook/{path} -> HTTP {code} {body[:120]}")

    print("Waiting for executions…")
    new_ids: list[str] = []
    for _ in range(90):
        time.sleep(4)
        now = latest_execution_ids(env, wf_id, limit=12)
        new_ids = sorted(now - before, key=int, reverse=True)
        if new_ids:
            break

    if not new_ids:
        print("No new executions detected within 6 minutes.")
        return 1

    for exec_id in new_ids[:4]:
        analyze_execution(env, exec_id, "Engine")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
