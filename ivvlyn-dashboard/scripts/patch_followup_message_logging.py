#!/usr/bin/env python3
"""
Follow-up engine: log full outbound text to `messages` + fix `activities` rows.

Problems fixed:
- Activities stored generic summaries ("Property recommendations sent") not the WhatsApp body
- Activities missing client_id (invisible on client-scoped views)
- Inbox threads only merge `conversations` + `messages` — follow-ups never reached `messages`
"""

from __future__ import annotations

import copy
import json
import uuid
from typing import Any

MARKER = "[ivvlyn] followup message logging v1"

FOLLOWUP_BRANCHES: tuple[dict[str, str], ...] = (
    {
        "prepare": "Prepare Log - Properties",
        "claude": "Claude - Properties Message",
        "log_supabase": "Log to Supabase - Properties",
        "log_messages": "Log Followup Message - Properties",
        "activity_type": "whatsapp_properties",
        "summary": "Property recommendations sent",
    },
    {
        "prepare": "Prepare Log - Urgent",
        "claude": "Claude - WhatsApp Urgent",
        "log_supabase": "Log to Supabase - Urgent",
        "log_messages": "Log Followup Message - Urgent",
        "activity_type": "whatsapp_urgent",
        "summary": "Urgent WhatsApp follow-up sent",
    },
    {
        "prepare": "Prepare Log - Social Proof",
        "claude": "Claude - Social Proof",
        "log_supabase": "Log to Supabase - Social Proof",
        "log_messages": "Log Followup Message - Social Proof",
        "activity_type": "whatsapp_social_proof",
        "summary": "Social proof story sent",
    },
    {
        "prepare": "Prepare Log - Breakup",
        "claude": "Claude - Breakup Message",
        "log_supabase": "Log to Supabase - Breakup",
        "log_messages": "Log Followup Message - Breakup",
        "activity_type": "whatsapp_breakup",
        "summary": "Final breakup message sent",
    },
)

VISIT_LOG_NODES: tuple[dict[str, str], ...] = (
    {
        "log_supabase": "Log to Supabase - 24hr Reminder",
        "activity_type": "reminder_24hr",
        "content": "24hr visit reminder sent",
    },
    {
        "log_supabase": "Log to Supabase - 2hr Reminder",
        "activity_type": "reminder_2hr",
        "content": "2hr reminder with maps sent",
    },
    {
        "log_supabase": "Log to Supabase - Post Visit",
        "activity_type": "post_visit_followup",
        "content": "Post visit follow-up sent",
    },
)


def _nodes_named(w: dict, name: str) -> list[dict]:
    return [n for n in w.get("nodes", []) if n.get("name") == name]


def _node_by_name(w: dict, name: str) -> dict | None:
    hits = _nodes_named(w, name)
    return hits[0] if hits else None


def _claude_body_expr(claude_node: str) -> str:
    return (
        f"={{ (() => {{ try {{ const t = $('{claude_node}').item.json.content;"
        f" return String((Array.isArray(t) ? t[0]?.text : t) || '').trim(); }}"
        f" catch (e) {{ return ''; }} }})() }}"
    )


def _route_lead_expr(field: str) -> str:
    return f"={{ $('Route By Action').item.json.{field} }}"


def _patch_prepare_log_branch(w: dict, branch: dict[str, str]) -> None:
    nodes = _nodes_named(w, branch["prepare"])
    if not nodes:
        return
    claude_expr = _claude_body_expr(branch["claude"])
    extra = [
        ("lead_uuid", _route_lead_expr("id"), "string"),
        ("client_id", _route_lead_expr("client_id"), "string"),
        ("message_body", claude_expr, "string"),
    ]
    for n in nodes:
        assigns = (
            n.setdefault("parameters", {})
            .setdefault("assignments", {})
            .setdefault("assignments", [])
        )
        by_name = {a.get("name"): a for a in assigns if isinstance(a, dict)}
        for name, value, typ in extra:
            if name in by_name:
                by_name[name]["value"] = value
            else:
                assigns.append(
                    {"id": f"id-{name}", "name": name, "value": value, "type": typ},
                )
        if "message_summary" in by_name:
            by_name["message_summary"]["value"] = claude_expr
        else:
            assigns.append(
                {"id": "id-message_summary", "name": "message_summary", "value": claude_expr, "type": "string"},
            )


def _activity_json_body(prepare_node: str, activity_type: str) -> str:
    return (
        f"={{ {{ "
        f'"lead_id": $(\'{prepare_node}\').item.json.lead_id, '
        f'"client_id": $(\'{prepare_node}\').item.json.client_id || null, '
        f'"type": "{activity_type}", '
        f'"channel": "whatsapp", '
        f'"direction": "outbound", '
        f'"content": $(\'{prepare_node}\').item.json.message_body || '
        f'$(\'{prepare_node}\').item.json.message_summary || "", '
        f'"is_automated": $(\'{prepare_node}\').item.json.automated !== false, '
        f'"status": "sent" '
        f"}} }}"
    )


def _messages_json_body(prepare_node: str) -> str:
    return (
        f"={{ (() => {{ "
        f"const prep = $('{prepare_node}').item.json || {{}}; "
        f"const body = String(prep.message_body || prep.message_summary || '').trim(); "
        f"const uuid = String(prep.lead_uuid || prep.id || '').trim(); "
        f"if (!uuid || !body) return {{}}; "
        f"return {{ "
        f"lead_id: uuid, "
        f"channel: 'whatsapp', "
        f"sender_type: 'follow_up', "
        f"message_body: body, "
        f"direction: 'outbound', "
        f"created_at: prep.timestamp || $now.toISO() "
        f"}}; "
        f"}})() }}"
    )


def _clone_log_messages_node(template: dict, name: str, json_body: str, position: list[int]) -> dict:
    node = copy.deepcopy(template)
    node["id"] = str(uuid.uuid4())
    node["name"] = name
    node["position"] = position
    node.setdefault("parameters", {})["jsonBody"] = json_body
    node["onError"] = "continueRegularOutput"
    return node


def _ensure_log_messages_node(w: dict, branch: dict[str, str], template: dict) -> None:
    name = branch["log_messages"]
    body = _messages_json_body(branch["prepare"])
    existing = _node_by_name(w, name)
    if existing:
        existing.setdefault("parameters", {})["jsonBody"] = body
        existing["onError"] = "continueRegularOutput"
        return

    prep = _node_by_name(w, branch["prepare"])
    log_sb = _node_by_name(w, branch["log_supabase"])
    if not prep or not log_sb:
        return
    pos = prep.get("position") or [0, 0]
    log_pos = log_sb.get("position") or [pos[0] + 180, pos[1]]
    w.setdefault("nodes", []).append(
        _clone_log_messages_node(template, name, body, [log_pos[0] - 90, log_pos[1]]),
    )


def _rewire_prepare_through_messages(con: dict, branch: dict[str, str]) -> None:
    prepare = branch["prepare"]
    log_messages = branch["log_messages"]
    log_supabase = branch["log_supabase"]
    outs = con.get(prepare, {}).get("main") or [[]]
    if not outs or not outs[0]:
        return
    outs[0] = [{"node": log_messages, "type": "main", "index": 0}]
    con[log_messages] = {
        "main": [[{"node": log_supabase, "type": "main", "index": 0}]],
    }


def _patch_log_supabase_branch(w: dict, branch: dict[str, str]) -> None:
    for n in _nodes_named(w, branch["log_supabase"]):
        n.setdefault("parameters", {})["jsonBody"] = _activity_json_body(
            branch["prepare"],
            branch["activity_type"],
        )


def _patch_visit_log_client_id(w: dict) -> None:
    for spec in VISIT_LOG_NODES:
        for n in _nodes_named(w, spec["log_supabase"]):
            jb = n.get("parameters", {}).get("jsonBody")
            if not isinstance(jb, str) or MARKER in jb:
                continue
            if '"client_id"' in jb:
                continue
            replacement = (
                f'={{ {{ "lead_id": $(\'Route By Visit Action\').item.json.lead_id, '
                f'"client_id": $(\'Route By Visit Action\').item.json.client_id || null, '
                f'"type": "{spec["activity_type"]}", "channel": "whatsapp", '
                f'"direction": "outbound", "content": "{spec["content"]}", '
                f'"is_automated": true, "status": "sent" }} }}'
            )
            n["parameters"]["jsonBody"] = replacement


def patch_followup_message_logging(w: dict) -> dict:
    """Idempotent: full follow-up bodies in messages + client_id on activities."""
    template = _node_by_name(w, "Log Outbound Message")
    if not template:
        raise SystemExit("Log Outbound Message node not found")

    for branch in FOLLOWUP_BRANCHES:
        _patch_prepare_log_branch(w, branch)
        _ensure_log_messages_node(w, branch, template)
        _patch_log_supabase_branch(w, branch)
        _rewire_prepare_through_messages(w.setdefault("connections", {}), branch)

    _patch_visit_log_client_id(w)
    return w


def main() -> None:
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    patch_followup_message_logging(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
