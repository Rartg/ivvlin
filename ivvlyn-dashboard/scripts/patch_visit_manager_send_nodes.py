#!/usr/bin/env python3
"""Patch only Site Visit Manager WhatsApp send nodes to use reachable visit config."""

from __future__ import annotations

import copy
import importlib.util
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
MARKER = "[ivvlyn] visit manager send nodes v1"

VISIT_SEND_NODES = (
    "Send WhatsApp - 24hr Reminder",
    "Send WhatsApp - 2hr Reminder",
    "Send WhatsApp - No Show",
    "Send WhatsApp - Post Visit",
)


def _load_template_patch():
    path = ROOT / "patch_whatsapp_templates.py"
    spec = importlib.util.spec_from_file_location("patch_whatsapp_templates", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_whatsapp_templates.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _node_by_name(workflow: dict[str, Any], name: str) -> dict[str, Any] | None:
    for node in workflow.get("nodes", []):
        if node.get("name") == name:
            return node
    return None


def patch_visit_manager_send_nodes(workflow: dict[str, Any]) -> dict[str, Any]:
    donor = copy.deepcopy(workflow)
    _load_template_patch().patch_whatsapp_templates(donor)

    for name in VISIT_SEND_NODES:
        src = _node_by_name(donor, name)
        dst = _node_by_name(workflow, name)
        if not src or not dst:
            raise SystemExit(f"{name} node not found")
        dst["parameters"] = copy.deepcopy(src.get("parameters", {}))
        notes = str(dst.get("notes") or "")
        if MARKER not in notes:
            dst["notes"] = (notes + "\n" + MARKER).strip()
    return workflow


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("Usage: patch_visit_manager_send_nodes.py <input.json> <output.json>")
    input_path = Path(sys.argv[1])
    output_path = Path(sys.argv[2])
    workflow = json.loads(input_path.read_text(encoding="utf-8"))
    patch_visit_manager_send_nodes(workflow)
    output_path.write_text(json.dumps(workflow, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"patched visit manager send nodes: {output_path}")


if __name__ == "__main__":
    main()
