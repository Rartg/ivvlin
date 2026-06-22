#!/usr/bin/env python3
"""Manual webhooks to trigger follow-up + visit hourly engines on demand."""

from __future__ import annotations

import uuid
from typing import Any

MARKER = "[ivvlyn] run engines webhook v2"

FOLLOWUP_WEBHOOK = "Webhook - Run Followup Engine"
VISIT_WEBHOOK = "Webhook - Run Visit Engine"

FOLLOWUP_TARGET = "Read Leads - Supabase"
VISIT_TARGET = "Read Leads - Visit Manager"


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def _remove_orphan_respond_nodes(w: dict) -> None:
    for name in ("Respond - Run Followup Engine", "Respond - Run Visit Engine"):
        w["nodes"] = [n for n in w.get("nodes", []) if n.get("name") != name]
        w.get("connections", {}).pop(name, None)


def _ensure_webhook(
    w: dict,
    *,
    webhook_name: str,
    path: str,
    target_name: str,
    position: list[int],
) -> None:
    existing = _node_by_name(w, webhook_name)
    if existing:
        p = existing.setdefault("parameters", {})
        p["responseMode"] = "onReceived"
        p["httpMethod"] = "POST"
        p["path"] = path
        con = w.setdefault("connections", {})
        con[webhook_name] = {
            "main": [[{"node": target_name, "type": "main", "index": 0}]]
        }
        return

    w.setdefault("nodes", []).append(
        {
            "parameters": {
                "httpMethod": "POST",
                "path": path,
                "responseMode": "onReceived",
                "options": {},
            },
            "id": str(uuid.uuid4()),
            "name": webhook_name,
            "type": "n8n-nodes-base.webhook",
            "typeVersion": 2.1,
            "position": [position[0] - 224, position[1]],
            "webhookId": str(uuid.uuid4()),
        }
    )

    con = w.setdefault("connections", {})
    con[webhook_name] = {
        "main": [[{"node": target_name, "type": "main", "index": 0}]]
    }


def patch_run_engines_webhook(w: dict) -> dict:
    _remove_orphan_respond_nodes(w)
    followup = _node_by_name(w, FOLLOWUP_TARGET)
    visit = _node_by_name(w, VISIT_TARGET)
    if not followup or not visit:
        return w

    _ensure_webhook(
        w,
        webhook_name=FOLLOWUP_WEBHOOK,
        path="run-followup-engine",
        target_name=FOLLOWUP_TARGET,
        position=followup.get("position", [-672, 4624]),
    )
    _ensure_webhook(
        w,
        webhook_name=VISIT_WEBHOOK,
        path="run-visit-engine",
        target_name=VISIT_TARGET,
        position=visit.get("position", [-672, 1024]),
    )
    return w
