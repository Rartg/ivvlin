#!/usr/bin/env python3
"""
Harden lead-capture persistence without rewiring the workflow.

The live lead-capture path already builds a canonical persist_body in
"Prep Persist Lead Request", but the HTTP node can still send its own stale
body and two code nodes still contain the retired tenant UUID. This patch keeps
connections intact and only fixes those persistence fields.
"""

from __future__ import annotations

import json
import sys
from copy import deepcopy
from pathlib import Path


OLD_CLIENT_ID = "1afe3351-fcc2-4aec-ba14-3b02666cddbb"
SSP_CLIENT_ID = "370d4053-be24-4368-8f8b-68d8d9da4b03"


def _node_by_name(workflow: dict, name: str) -> dict:
    matches = [n for n in workflow.get("nodes", []) if n.get("name") == name]
    if not matches:
        raise SystemExit(f"missing node: {name}")
    if len(matches) > 1:
        raise SystemExit(f"duplicate node name: {name}")
    return matches[0]


def _replace_legacy_client_default(code: str, node_name: str) -> str:
    if OLD_CLIENT_ID not in code:
        return code
    patched = code.replace(OLD_CLIENT_ID, SSP_CLIENT_ID)
    if OLD_CLIENT_ID in patched:
        raise SystemExit(f"{node_name}: legacy client id still present after patch")
    return patched


def patch_lead_capture_client_persist(workflow: dict) -> dict:
    patched = deepcopy(workflow)

    normalize = _node_by_name(patched, "Normalize Lead Data")
    normalize_params = normalize.setdefault("parameters", {})
    normalize_code = normalize_params.get("jsCode")
    if not isinstance(normalize_code, str):
        raise SystemExit("Normalize Lead Data: missing jsCode")
    normalize_params["jsCode"] = _replace_legacy_client_default(
        normalize_code,
        "Normalize Lead Data",
    )

    prep = _node_by_name(patched, "Prep Persist Lead Request")
    prep_params = prep.setdefault("parameters", {})
    prep_code = prep_params.get("jsCode")
    if not isinstance(prep_code, str):
        raise SystemExit("Prep Persist Lead Request: missing jsCode")
    prep_params["jsCode"] = _replace_legacy_client_default(
        prep_code,
        "Prep Persist Lead Request",
    )

    persist = _node_by_name(patched, "Persist Lead - Supabase")
    persist_params = persist.setdefault("parameters", {})
    persist_params["method"] = "={{ $json.persist_method || 'POST' }}"
    persist_params["url"] = "={{ $json.persist_url || ($env.SUPABASE_URL + '/rest/v1/leads') }}"
    persist_params["jsonBody"] = "={{ JSON.stringify($json.persist_body) }}"

    for name in ("Normalize Lead Data", "Prep Persist Lead Request", "Persist Lead - Supabase"):
        node = _node_by_name(patched, name)
        if OLD_CLIENT_ID in json.dumps(node, sort_keys=True):
            raise SystemExit(f"{name}: legacy client id still present")

    return patched


def main() -> None:
    if len(sys.argv) not in (2, 3):
        raise SystemExit("usage: patch_lead_capture_client_persist.py <input.json> [output.json]")
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2]) if len(sys.argv) == 3 else None
    workflow = json.loads(src.read_text(encoding="utf-8"))
    patched = patch_lead_capture_client_persist(workflow)
    payload = json.dumps(patched, indent=2)
    if dst:
        dst.write_text(payload + "\n", encoding="utf-8")
    else:
        sys.stdout.write(payload)


if __name__ == "__main__":
    main()
