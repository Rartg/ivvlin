#!/usr/bin/env python3
"""
Ensure full WhatsApp threads reach Supabase `messages`:
- Inbound customer text on lead-capture welcome path (Interakt/Meta first touch).
- Intro video outbound after Send Intro Video Link.
- UUID-only lead_id on all log nodes (messages.lead_id is uuid).
"""

from __future__ import annotations

import copy
import json
import uuid
from typing import Any

MARKER = "[ivvlyn] message logging"

UUID_LEAD_EXPR = """(() => {
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function firstJson(node) {
    try { return $(node).first().json || {}; } catch (e) { return {}; }
  }
  function pickUuid() {
    const nodes = [
      'Persist Lead - Supabase',
      'Read Leads - Reply Detection',
      'Normalize Lead Data',
      'Update Duplicate in Supabase',
    ];
    for (const n of nodes) {
      const raw = firstJson(n);
      const row = Array.isArray(raw) ? (raw[0] || {}) : (raw || {});
      const id = String(row.id || '').trim();
      if (UUID_RE.test(id)) return id;
    }
    return '';
  }
  return pickUuid();
})()"""

LOG_INBOUND_REPLY_EXPR = f"""={{{{ (() => {{
  const leadKey = {UUID_LEAD_EXPR};
  const ext = $('Extract Phone Number').first().json || {{}};
  return {{
    lead_id: leadKey || null,
    channel: ext.channel || 'whatsapp',
    sender_type: 'lead',
    message_body: String(ext.message_body || ext.text || ext.message || '').trim(),
    direction: 'inbound',
    provider_message_id: String(ext.message_id || ext.whatsapp_message_id || '').trim(),
    created_at: $now.toISO()
  }};
}})() }}}}"""

LOG_INBOUND_CAPTURE_EXPR = f"""={{{{ (() => {{
  const leadKey = {UUID_LEAD_EXPR};
  const nl = $('Normalize Lead Data').first().json || {{}};
  const body = String(
    nl.message_body || nl.message || nl.text || nl.inbound_text || ''
  ).trim();
  return {{
    lead_id: leadKey || null,
    channel: nl.channel || 'whatsapp',
    sender_type: 'lead',
    message_body: body,
    direction: 'inbound',
    provider_message_id: String(nl.whatsapp_message_id || nl.message_id || '').trim(),
    created_at: $now.toISO()
  }};
}})() }}}}"""

LOG_INTRO_VIDEO_EXPR = f"""={{{{ (() => {{
  const leadKey = {UUID_LEAD_EXPR};
  let link = '';
  try {{
    const prep = $('Prepare WA Request').first().json || {{}};
    link = String(prep.primary_video_url || '').trim();
  }} catch (e) {{}}
  if (!link) {{
    try {{
      const bm = $('Budget Matcher').first().json || {{}};
      link = String(bm.primary_video_url || (bm.primary_project && bm.primary_project.video_url) || '').trim();
    }} catch (e2) {{}}
  }}
  if (!link) link = 'https://youtu.be/NKRHTXwnvC0?si=nT6FuVwByhSSiOvT';
  const body = 'Namaste! 🙏\\n\\nWelcome to Sarthak Singapore Group — where trust meets excellence.\\n\\n' + link + '\\n\\n🎥';
  return {{
    lead_id: leadKey || null,
    channel: 'whatsapp',
    sender_type: 'vaani_ai',
    message_body: body,
    direction: 'outbound',
    provider_message_id: '',
    created_at: $now.toISO()
  }};
}})() }}}}"""


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def _clone_log_node(template: dict, name: str, json_body: str, position_offset: tuple[int, int] = (0, 0)) -> dict:
    node = copy.deepcopy(template)
    node["id"] = str(uuid.uuid4())
    node["name"] = name
    pos = node.get("position") or [0, 0]
    node["position"] = [pos[0] + position_offset[0], pos[1] + position_offset[1]]
    node.setdefault("parameters", {})["jsonBody"] = json_body
    node["onError"] = "continueRegularOutput"
    return node


def _ensure_node(w: dict, name: str, json_body: str, template_name: str = "Log Outbound Message") -> None:
    existing = _node_by_name(w, name)
    if existing:
        existing.setdefault("parameters", {})["jsonBody"] = json_body
        existing["onError"] = "continueRegularOutput"
        return
    template = _node_by_name(w, template_name)
    if not template:
        raise SystemExit(f"{template_name} node not found — cannot clone log node")
    w.setdefault("nodes", []).append(_clone_log_node(template, name, json_body, (120, 80)))


def _rewire(con: dict, source: str, old_target: str, new_middle: str) -> None:
    """Insert new_middle between source and old_target on the first main output."""
    outs = con.get(source, {}).get("main") or [[]]
    if not outs or not outs[0]:
        return
    branch = outs[0]
    for edge in branch:
        if edge.get("node") == old_target:
            edge["node"] = new_middle
            break
    con[new_middle] = {"main": [[{"node": old_target, "type": "main", "index": 0}]]}


def _fix_intro_video_log_wiring(con: dict, w: dict | None = None) -> None:
    """Intro → welcome send once. If welcome cooldown guard exists, route through it only."""
    guard = "Outbound Cooldown Guard - Welcome"
    node_names = {n.get("name") for n in (w or {}).get("nodes", []) if n.get("name")}
    use_guard = guard in node_names

    log_out = con.get("Log Intro Video Message", {}).get("main") or [[]]
    if log_out and log_out[0] and any(e.get("node") == "Send WhatsApp to Lead" for e in log_out[0]):
        con.pop("Log Intro Video Message", None)

    intro_out = con.setdefault("Send Intro Video Link", {}).setdefault("main", [[]])
    if not intro_out:
        intro_out.append([])
    branch: list[dict] = []
    if use_guard:
        branch.append({"node": guard, "type": "main", "index": 0})
    else:
        branch.append({"node": "Send WhatsApp to Lead", "type": "main", "index": 0})
    branch.append({"node": "Log Intro Video Message", "type": "main", "index": 0})

    seen: set[tuple] = set()
    deduped = []
    for edge in branch:
        key = (edge.get("node"), edge.get("type"), edge.get("index", 0))
        if key in seen:
            continue
        seen.add(key)
        deduped.append(edge)
    intro_out[0] = deduped


def _append_parallel(con: dict, source: str, target: str) -> None:
    outs = con.setdefault(source, {}).setdefault("main", [[]])
    if not outs:
        outs.append([])
    branch = outs[0]
    if any(e.get("node") == target for e in branch):
        return
    branch.append({"node": target, "type": "main", "index": 0})


def patch_log_inbound_reply(w: dict) -> None:
    n = _node_by_name(w, "Log Inbound Message")
    if not n:
        return
    n.setdefault("parameters", {})["jsonBody"] = LOG_INBOUND_REPLY_EXPR
    n["onError"] = "continueRegularOutput"


def _fix_lead_capture_log_wiring(con: dict) -> None:
    """Log inbound in parallel — never serial before Prepare WA (that drops Claude text)."""
    chp = con.setdefault("Check Has Phone", {}).setdefault("main", [[]])
    if not chp:
        chp.append([])
    branch = chp[0]
    if not any(e.get("node") == "Prepare WA Request" for e in branch):
        branch.append({"node": "Prepare WA Request", "type": "main", "index": 0})
    _append_parallel(con, "Check Has Phone", "Log Inbound - Lead Capture")
    lic = con.get("Log Inbound - Lead Capture", {}).get("main") or [[]]
    if lic and lic[0]:
        lic[0] = [e for e in lic[0] if e.get("node") != "Prepare WA Request"]
        if not lic[0]:
            con.pop("Log Inbound - Lead Capture", None)


def patch_message_logging(w: dict) -> dict:
    patch_log_inbound_reply(w)

    _ensure_node(w, "Log Inbound - Lead Capture", LOG_INBOUND_CAPTURE_EXPR)
    _ensure_node(w, "Log Intro Video Message", LOG_INTRO_VIDEO_EXPR)

    con = w.setdefault("connections", {})

    _fix_lead_capture_log_wiring(con)

    # Intro video → welcome text on main path; log intro in parallel (serial HTTP log drops send payload).
    if _node_by_name(w, "Send Intro Video Link") and _node_by_name(w, "Send WhatsApp to Lead"):
        _fix_intro_video_log_wiring(con, w)

    # Reply path: log inbound in parallel with AI (Check AI Mode output 0).
    _append_parallel(con, "Check AI Mode", "Log Inbound Message")

    return w


if __name__ == "__main__":
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    wf = json.loads(path.read_text(encoding="utf-8"))
    patch_message_logging(wf)
    sys.stdout.write(json.dumps(wf))
