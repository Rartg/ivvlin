#!/usr/bin/env python3
"""Wire inbound reply path through Stage Calculator + Supabase lead sync before WhatsApp send."""

from __future__ import annotations

import json
import uuid
from pathlib import Path

from patch_visit_followup import PARSE_SCHEDULE_JS, patch_update_lead_enhanced

UPDATE_LEAD_URL = (
    "={{ (() => {"
    "  const rb = $('Rule-Based Scoring Engine').first().json || {};"
    "  const lid = String(rb.lead_id || rb.id || '').trim();"
    "  const cid = String(rb.client_id || '').trim();"
    "  const base = String($env.SUPABASE_URL || '').replace(/\\/$/, '');"
    "  if (lid) return base + '/rest/v1/leads?lead_id=eq.' + encodeURIComponent(lid);"
    "  const phone = String($('Extract Phone Number').first().json.phone || rb.phone || '').trim();"
    "  if (phone && cid) {"
    "    return base + '/rest/v1/leads?phone=eq.' + encodeURIComponent(phone)"
    "      + '&client_id=eq.' + encodeURIComponent(cid);"
    "  }"
    "  throw new Error('update_lead_missing_lead_id');"
    "})() }}"
)

STAGE_MAP_JS = (
    "function __ivvDbStage(s){"
    "const m={intro_sent:'contacted',configuration_sent:'qualified',budget_received:'interested',"
    "visit_push:'follow_up',visit_day_collected:'follow_up',visit_time_collected:'follow_up',"
    "visit_scheduled:'site_visit_booked',visited:'site_visit_completed',negotiating:'negotiation',"
    "closed_won:'won',closed_lost:'lost',blocked:'dnd'};"
    "const x=String(s||'new').toLowerCase();"
    "return m[x]||x;}"
)

SYNC_LEAD_BODY = (
    "={{ (() => {"
    + STAGE_MAP_JS
    + PARSE_SCHEDULE_JS
    + "  const st = $('Stage Calculator').item.json || {};"
    "  const rb = $('Rule-Based Scoring Engine').first().json || {};"
    "  const inboundMsg = String(rb.message_body || rb.text || '').trim();"
    "  const syntheticFirstTouchNoReply = inboundMsg && !rb.last_reply_at && !rb.last_customer_message_at && ("
    "    /^meta lead form submission\\b/i.test(inboundMsg) ||"
    "    /^interested in .{2,80}(,\\s*)?send me details\\b/i.test(inboundMsg) ||"
    "    /^interested in .{2,80}#[a-z0-9 _-]+$/i.test(inboundMsg)"
    "  );"
    "  const realCustomerReply = !!inboundMsg && !syntheticFirstTouchNoReply;"
    "  const nextStage = String(st.next_stage || '');"
    "  let nextFollowUp = null;"
    "  if (nextStage === 'site_visit_booked') {"
    "    nextFollowUp = parseVisitSchedule(st) || null;"
    "  }"
    "  const patch = {"
    "    score: st.new_score != null ? st.new_score : rb.new_score,"
    "    status: st.new_status || rb.new_status,"
    "    stage: __ivvDbStage(st.next_stage),"
    "    dnd: rb.blocked ? true : false,"
    "    follow_up_paused: st.follow_up_paused || rb.follow_up_paused || false,"
    "    preferred_language: st.preferred_language || rb.preferred_language || rb.detected_language || 'en',"
    "    brochure_sent: st.brochure_sent || rb.brochure_sent || false,"
    "    alternate_brochure_sent: st.alternate_brochure_sent || rb.alternate_brochure_sent || false,"
    "  };"
    "  if (realCustomerReply) {"
    "    patch.last_reply_at = $now.toISO();"
    "    patch.last_contact_at = $now.toISO();"
    "    patch.last_customer_message_at = $now.toISO();"
    "  }"
    "  if (rb.bhk_preference) patch.bhk_preference = rb.bhk_preference;"
    "  if (rb.location_preference) patch.location_preference = rb.location_preference;"
    "  if (rb.budget) patch.budget = rb.budget;"
    "  if (nextFollowUp) patch.next_follow_up = nextFollowUp;"
    "  return patch;"
    "})() }}"
)


def _node_names(w: dict) -> set[str]:
    return {n.get("name") for n in w.get("nodes", []) if n.get("name")}


def patch_update_lead_enhanced_url(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Update Lead - Enhanced":
            continue
        p = n.setdefault("parameters", {})
        p["method"] = "PATCH"
        p["url"] = UPDATE_LEAD_URL
        return
    raise SystemExit("Update Lead - Enhanced node not found")


def patch_update_lead_sync_fields(w: dict) -> None:
    """Persist score, stage, bhk/location/budget on every inbound reply."""
    for n in w.get("nodes", []):
        if n.get("name") != "Update Lead - Enhanced":
            continue
        n.setdefault("parameters", {})["jsonBody"] = SYNC_LEAD_BODY
        return
    raise SystemExit("Update Lead - Enhanced node not found")


def patch_reply_path_connections(w: dict) -> None:
    """
    Main reply path must sync score/stage to Supabase on every inbound turn:
    Parse Enhanced Reply → Stage Calculator → Update Lead - Enhanced → Send Enhanced WA Reply
    """
    con = w.setdefault("connections", {})
    names = _node_names(w)

    parse = "Parse Enhanced Reply"
    stage = "Stage Calculator"
    update = "Update Lead - Enhanced"
    send_wa = "Send Enhanced WA Reply"
    log_out = "Log Outbound Message"
    zoho = "Prep Zoho Payload"

    required = [parse, stage, update, send_wa]
    missing = [n for n in required if n not in names]
    if missing:
        raise SystemExit(f"patch_sync_lead_score: missing nodes: {missing}")

    con[parse] = {"main": [[{"node": stage, "type": "main", "index": 0}]]}

    stage_row = [{"node": update, "type": "main", "index": 0}]
    for extra in ("Visit Record Gate", "Send Visit Map WhatsApp"):
        if extra in names:
            stage_row.append({"node": extra, "type": "main", "index": 0})
    con[stage] = {"main": [stage_row]}

    update_row = [{"node": send_wa, "type": "main", "index": 0}]
    if zoho in names:
        update_row.append({"node": zoho, "type": "main", "index": 0})
    con[update] = {"main": [update_row]}

    con[send_wa] = {"main": [[{"node": log_out, "type": "main", "index": 0}]]}


RBSE_SYNC_NODE = "Sync Lead Score - RBSE"

RBSE_SYNC_BODY = (
    "={{ (() => {"
    + STAGE_MAP_JS
    + "  const rb = $('Rule-Based Scoring Engine').first().json || {};"
    "  const inboundMsg = String(rb.message_body || rb.text || '').trim();"
    "  const syntheticFirstTouchNoReply = inboundMsg && !rb.last_reply_at && !rb.last_customer_message_at && ("
    "    /^meta lead form submission\\b/i.test(inboundMsg) ||"
    "    /^interested in .{2,80}(,\\s*)?send me details\\b/i.test(inboundMsg) ||"
    "    /^interested in .{2,80}#[a-z0-9 _-]+$/i.test(inboundMsg)"
    "  );"
    "  const realCustomerReply = !!inboundMsg && !syntheticFirstTouchNoReply;"
    "  const patch = {"
    "    score: rb.new_score,"
    "    status: rb.new_status,"
    "    dnd: rb.blocked ? true : false,"
    "    follow_up_paused: rb.follow_up_paused || false,"
    "  };"
    "  if (realCustomerReply) {"
    "    patch.last_reply_at = $now.toISO();"
    "    patch.last_contact_at = $now.toISO();"
    "    patch.last_customer_message_at = $now.toISO();"
    "  }"
    "  if (rb.bhk_preference) patch.bhk_preference = rb.bhk_preference;"
    "  if (rb.location_preference) patch.location_preference = rb.location_preference;"
    "  if (rb.budget) patch.budget = rb.budget;"
    "  if (rb.next_stage) patch.stage = __ivvDbStage(rb.next_stage);"
    "  else if (rb.stage) patch.stage = __ivvDbStage(rb.stage);"
    "  return patch;"
    "})() }}"
)


def patch_rbse_parallel_sync(w: dict) -> None:
    """Persist score immediately after Rule-Based Scoring — does not wait for Claude reply path."""
    names = _node_names(w)
    if "Rule-Based Scoring Engine" not in names:
        return

    auth = (
        "={{ 'Bearer ' + ($env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY || '') }}"
    )
    hdr_key = "={{ $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY }}"

    node = None
    for n in w.get("nodes", []):
        if n.get("name") == RBSE_SYNC_NODE:
            node = n
            break

    if not node:
        pos = [1200, 4100]
        for n in w.get("nodes", []):
            if n.get("name") == "Rule-Based Scoring Engine":
                p = n.get("position") or [1200, 3900]
                pos = [p[0] + 220, p[1] + 120]
                break
        node = {
            "parameters": {
                "method": "PATCH",
                "url": UPDATE_LEAD_URL,
                "authentication": "none",
                "sendHeaders": True,
                "headerParameters": {
                    "parameters": [
                        {"name": "apikey", "value": hdr_key},
                        {"name": "Authorization", "value": auth},
                        {"name": "Content-Type", "value": "application/json"},
                        {"name": "Prefer", "value": "return=minimal"},
                    ]
                },
                "sendBody": True,
                "specifyBody": "json",
                "jsonBody": RBSE_SYNC_BODY,
            },
            "id": str(uuid.uuid4()),
            "name": RBSE_SYNC_NODE,
            "type": "n8n-nodes-base.httpRequest",
            "typeVersion": 4.2,
            "position": pos,
            "onError": "continueRegularOutput",
        }
        w.setdefault("nodes", []).append(node)
    else:
        p = node.setdefault("parameters", {})
        p["method"] = "PATCH"
        p["url"] = UPDATE_LEAD_URL
        p["jsonBody"] = RBSE_SYNC_BODY
        p["onError"] = "continueRegularOutput"

    con = w.setdefault("connections", {})
    rbse = "Rule-Based Scoring Engine"
    rows = con.get(rbse, {}).get("main") or [[]]
    row = list(rows[0]) if rows else []
    targets = {x.get("node") for x in row if isinstance(x, dict)}
    if RBSE_SYNC_NODE not in targets:
        row.append({"node": RBSE_SYNC_NODE, "type": "main", "index": 0})
    con[rbse] = {"main": [row]}
    con[RBSE_SYNC_NODE] = {"main": [[]]}


def patch_sync_lead_score(w: dict) -> dict:
    patch_update_lead_enhanced(w)
    patch_update_lead_enhanced_url(w)
    patch_update_lead_sync_fields(w)
    patch_reply_path_connections(w)
    patch_rbse_parallel_sync(w)
    import importlib.util
    from pathlib import Path

    path = Path(__file__).resolve().parent / "patch_outbound_cooldown_guard.py"
    spec = importlib.util.spec_from_file_location("patch_outbound_cooldown_guard", path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    mod.patch_outbound_cooldown_guard(w)
    return w


if __name__ == "__main__":
    import sys

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    wf = json.loads(path.read_text(encoding="utf-8"))
    patch_sync_lead_score(wf)
    sys.stdout.write(json.dumps(wf))
