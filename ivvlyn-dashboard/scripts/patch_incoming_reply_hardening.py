#!/usr/bin/env python3
"""Hardening for Workflow 3: Incoming Reply / Smart Router."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

MARKER = "[ivvlyn] incoming reply hardening v2 empty-inbound-guard"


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
        "let ext = {}; try { ext = $('Extract Phone Number').first().json || {}; } catch (e) {} "
        "if (ext.skip_ai_reply === true || String(ext.skip_ai_reply).toLowerCase() === 'true') return 'human'; "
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


def _patch_extract_phone_number(workflow: dict[str, Any]) -> None:
    node = _node_by_name(workflow, "Extract Phone Number")
    if not node:
        raise SystemExit("Extract Phone Number node not found")

    node.setdefault("parameters", {})["jsCode"] = f"""const staticData = $getWorkflowStaticData('global');
staticData._waDedupe = staticData._waDedupe || {{}};
const NOW = Date.now();
for (const k of Object.keys(staticData._waDedupe)) {{
  if (NOW - staticData._waDedupe[k] > 300000) delete staticData._waDedupe[k];
}}

function extractMid(rec) {{
  if (!rec || typeof rec !== 'object') return '';
  const b = rec.body !== undefined ? rec.body : rec;
  if (b.whatsapp_message_id) return String(b.whatsapp_message_id).trim();
  if (b.message_id) return String(b.message_id).trim();
  try {{
    const entry = b.entry?.[0];
    const ch = entry?.changes?.[0];
    const m = ch?.value?.messages?.[0];
    if (m?.id) return String(m.id).trim();
  }} catch (e) {{}}
  return '';
}}

function payloadMessage(rec) {{
  if (!rec || typeof rec !== 'object') return null;
  const b = rec.body !== undefined ? rec.body : rec;
  try {{
    const m = b.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (m) return m;
  }} catch (e) {{}}
  return null;
}}

function extractText(rec) {{
  const b = rec.body !== undefined ? rec.body : rec;
  const m = payloadMessage(rec);
  if (m) {{
    const type = String(m.type || '').toLowerCase();
    if (type === 'text') return m.text?.body || '';
    if (type === 'button') return m.button?.text || m.button?.payload || '';
    if (type === 'interactive') {{
      return m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '';
    }}
    return '';
  }}
  return b.message ?? b.text ?? b.message_body ?? b.Body ?? itemTextFallback(b);
}}

function itemTextFallback(b) {{
  if (!b || typeof b !== 'object') return '';
  return typeof b.body === 'string' ? b.body : '';
}}

function cleanInboundText(v) {{
  let s = String(v == null ? '' : v).trim();
  if (/^(none|null|undefined)$/i.test(s)) s = '';
  return s;
}}

const items = $input.all();
if (items.length) {{
  const mid = extractMid(items[0].json) || extractMid(items[0].json.body);
  if (mid) {{
    staticData._waDedupe[mid] = NOW;
  }}
}}

const results = [];
for (const item of items) {{
  const b = item.json.body || item.json;
  let phone = b.mobile || b.from || b.From || b.senderId || b.SenderId
    || b.phone || item.json.phone || item.json.senderId || '';
  let msg = cleanInboundText(extractText(item.json));
  if (!msg) msg = cleanInboundText(item.json.text || item.json.message_body || '');
  const channel = b.channel
    || item.json.channel || 'whatsapp';
  const instaPsid = b.instagram_psid
    || item.json.instagram_psid || '';
  const fbPsid = b.facebook_psid
    || item.json.facebook_psid || '';
  const commentId = b.extra?.comment_id
    || item.json.comment_id || '';
  const clientId = b.client_id
    || item.json.client_id || '';
  const messageId = (b.whatsapp_message_id || b.message_id || item.json.whatsapp_message_id || item.json.message_id || extractMid(item.json) || '').toString().trim();
  phone = String(phone).replace(/^whatsapp:/i, '')
    .replace(/[\\s\\-\\(\\)\\[\\]]/g, '');
  let digits = String(phone).replace(/\\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) digits = '91' + digits;
  const waTo = digits;
  const clean_phone = digits.length ? ('+' + digits) : phone;
  const skipAiReply = !msg;
  results.push({{ json: {{
    clean_phone: clean_phone,
    phone: waTo,
    message_body: msg,
    message_id: messageId,
    channel,
    instagram_psid: instaPsid,
    facebook_psid: fbPsid,
    comment_id: commentId,
    client_id: clientId,
    skip_ai_reply: skipAiReply,
    skip_reason: skipAiReply ? 'empty_or_non_text_inbound' : ''
  }} }});
}}
return results;
"""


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
    _patch_extract_phone_number(workflow)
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
