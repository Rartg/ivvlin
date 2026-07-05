#!/usr/bin/env python3
"""Hardening for Meta Webhook leadgen forwarding safety."""

from __future__ import annotations

import json
import sys
from copy import deepcopy
from pathlib import Path
from typing import Any

MARKER = "[ivvlyn] meta webhook hardening v1"

FORWARD_JSON_BODY = """={{ (() => {
  // [ivvlyn] meta webhook hardening v1
  const p = $json || {};
  const phone = String(p.phone || p.phone_number || '').replace(/\\D/g, '');
  const clientId = String(p.client_id || '').trim();
  const source = String(p.source || '').trim();
  if (p.event !== 'lead_capture') {
    throw new Error('meta_forward_skip_non_lead_capture');
  }
  if (!clientId) {
    throw new Error('meta_forward_missing_client_id');
  }
  if (!phone || phone.length < 12) {
    throw new Error('meta_forward_missing_phone');
  }
  if (source !== 'meta_lead_form') {
    throw new Error('meta_forward_unexpected_source');
  }
  return {
    ...p,
    phone,
    phone_number: phone,
    channel: p.channel || 'facebook',
    preferred_channel: p.preferred_channel || 'whatsapp',
    source,
  };
})() }}"""


def _node_by_name(workflow: dict[str, Any], name: str) -> dict[str, Any]:
    matches = [n for n in workflow.get("nodes", []) if n.get("name") == name]
    if not matches:
        raise SystemExit(f"missing node: {name}")
    if len(matches) > 1:
        raise SystemExit(f"duplicate node name: {name}")
    return matches[0]


def patch_meta_webhook_hardening(workflow: dict[str, Any]) -> dict[str, Any]:
    patched = deepcopy(workflow)

    forward = _node_by_name(patched, "Forward Meta Lead Capture")
    params = forward.setdefault("parameters", {})
    params["method"] = "POST"
    params["url"] = "={{ String($env.N8N_WEBHOOK_BASE || $env.N8N_BASE_URL || 'https://n8n.ivvlin.com').replace(/\\/$/, '') + '/webhook/lead-capture' }}"
    params["sendBody"] = True
    params["specifyBody"] = "json"
    params["jsonBody"] = FORWARD_JSON_BODY
    forward["onError"] = "continueRegularOutput"
    notes = str(forward.get("notes") or "")
    if MARKER not in notes:
        forward["notes"] = (notes + "\n" + MARKER).strip()

    process = _node_by_name(patched, "Process Meta Leadgen")
    process["onError"] = "continueRegularOutput"
    code = process.setdefault("parameters", {}).get("jsCode")
    if not isinstance(code, str):
        raise SystemExit("Process Meta Leadgen missing jsCode")
    if "$$1" in code or "$$2" in code:
        raise SystemExit("Process Meta Leadgen contains expression-escaped replacement backrefs")

    return patched


def main() -> None:
    if len(sys.argv) not in (2, 3):
        raise SystemExit("usage: patch_meta_webhook_hardening.py <input.json> [output.json]")
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2]) if len(sys.argv) == 3 else None
    workflow = json.loads(src.read_text(encoding="utf-8"))
    patched = patch_meta_webhook_hardening(workflow)
    payload = json.dumps(patched, indent=2, ensure_ascii=False)
    if dst:
        dst.write_text(payload + "\n", encoding="utf-8")
    else:
        sys.stdout.write(payload)


if __name__ == "__main__":
    main()
