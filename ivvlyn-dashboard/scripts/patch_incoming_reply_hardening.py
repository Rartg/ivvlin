#!/usr/bin/env python3
"""Hardening for Workflow 3: Incoming Reply / Smart Router."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

MARKER = "[ivvlyn] incoming reply hardening v1"


def _node_by_name(workflow: dict[str, Any], name: str) -> dict[str, Any] | None:
    for node in workflow.get("nodes", []):
        if node.get("name") == name:
            return node
    return None


def _patch_check_ai_mode(workflow: dict[str, Any]) -> None:
    node = _node_by_name(workflow, "Check AI Mode")
    if not node:
        raise SystemExit("Check AI Mode node not found")

    params = node.setdefault("parameters", {})
    conditions = params.setdefault("conditions", {}).setdefault("conditions", [])
    if len(conditions) < 2:
        raise SystemExit("Check AI Mode conditions format changed")

    mode_expr = (
        "={{ (() => { "
        f"/* {MARKER} */ "
        "const row = Array.isArray($json) ? ($json[0] || {}) : ($json || {}); "
        "return String(row.mode || 'ai').toLowerCase(); "
        "})() }}"
    )
    conditions[0]["leftValue"] = mode_expr
    conditions[0]["rightValue"] = "ai"
    conditions[0]["operator"] = {"type": "string", "operation": "equals"}

    conditions[1]["leftValue"] = mode_expr
    conditions[1]["rightValue"] = ""
    conditions[1]["operator"] = {"type": "string", "operation": "equals"}
    params.setdefault("conditions", {})["combinator"] = "or"


def _patch_log_inbound_message(workflow: dict[str, Any]) -> None:
    node = _node_by_name(workflow, "Log Inbound Message")
    if not node:
        raise SystemExit("Log Inbound Message node not found")

    node["onError"] = "continueRegularOutput"
    node.setdefault("parameters", {})["jsonBody"] = """={{ (() => {
  // [ivvlyn] incoming reply hardening v1
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function firstRow(node) {
    try {
      const raw = $(node).first().json || {};
      return Array.isArray(raw) ? (raw[0] || {}) : (raw || {});
    } catch (e) {
      return {};
    }
  }
  const candidates = [
    firstRow('Read Leads - Reply Detection').id,
    firstRow('Persist Lead - Supabase').id,
    firstRow('Normalize Lead Data').id,
    firstRow('Update Duplicate in Supabase').id,
  ].map((v) => String(v || '').trim());
  const leadKey = candidates.find((v) => UUID_RE.test(v)) || '';
  const ext = firstRow('Extract Phone Number');
  return {
    lead_id: leadKey || null,
    channel: ext.channel || 'whatsapp',
    sender_type: 'lead',
    message_body: String(ext.message_body || ext.text || ext.message || '').trim(),
    direction: 'inbound',
    provider_message_id: String(ext.message_id || ext.whatsapp_message_id || '').trim(),
    created_at: $now.toISO()
  };
})() }}"""


def _patch_log_outbound_message(workflow: dict[str, Any]) -> None:
    node = _node_by_name(workflow, "Log Outbound Message")
    if not node:
        raise SystemExit("Log Outbound Message node not found")

    node["onError"] = "continueRegularOutput"
    node.setdefault("parameters", {})["jsonBody"] = """={{ (() => {
  // [ivvlyn] incoming reply hardening v1
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function firstRow(node) {
    try {
      const raw = $(node).first().json || {};
      return Array.isArray(raw) ? (raw[0] || {}) : (raw || {});
    } catch (e) {
      return {};
    }
  }
  const row = firstRow('Read Leads - Reply Detection');
  const lead = firstRow('Normalize Lead Data');
  const persisted = firstRow('Persist Lead - Supabase');
  const parsed = firstRow('Parse Enhanced Reply');
  const prep = firstRow('Prepare WA Request');
  const candidates = [
    persisted.id,
    row.id,
    lead.id,
    row.lead_id,
    lead.lead_id,
  ].map((v) => String(v || '').trim());
  const leadKey = candidates.find((v) => UUID_RE.test(v)) || '';
  const body = String(parsed.reply_text || prep.wa_message_text || '').trim();
  return {
    lead_id: leadKey || null,
    channel: 'whatsapp',
    sender_type: 'vaani_ai',
    message_body: body,
    direction: 'outbound',
    provider_message_id: '',
    created_at: $now.toISO()
  };
})() }}"""


def patch_incoming_reply_hardening(workflow: dict[str, Any]) -> dict[str, Any]:
    _patch_check_ai_mode(workflow)
    _patch_log_inbound_message(workflow)
    _patch_log_outbound_message(workflow)
    return workflow


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("Usage: patch_incoming_reply_hardening.py <input.json> <output.json>")
    input_path = Path(sys.argv[1])
    output_path = Path(sys.argv[2])
    workflow = json.loads(input_path.read_text(encoding="utf-8"))
    patch_incoming_reply_hardening(workflow)
    output_path.write_text(json.dumps(workflow, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"patched incoming reply hardening: {output_path}")


if __name__ == "__main__":
    main()
