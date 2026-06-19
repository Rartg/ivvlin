#!/usr/bin/env python3
"""Audit n8n Vaani workflow: orphans, stale refs, missing wiring."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_wf(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def audit(w: dict) -> dict:
    nodes = {n["name"]: n for n in w.get("nodes", [])}
    con = w.get("connections", {})
    all_names = set(nodes.keys())

    triggers: set[str] = set()
    for n in w.get("nodes", []):
        t = n.get("type", "")
        if (
            "webhook" in t.lower()
            or "trigger" in t.lower()
            or t.endswith("manualTrigger")
            or "respondToWebhook" in t
        ):
            triggers.add(n["name"])

    has_in: set[str] = set()
    has_out: set[str] = set()
    for src, outs in con.items():
        has_out.add(src)
        for branches in outs.values():
            for br in branches:
                for link in br:
                    has_in.add(link["node"])

    orphans = sorted(n for n in all_names if n not in has_in and n not in triggers)
    dead_ends = sorted(n for n in all_names if n not in has_out and n not in triggers)

    stale_refs: list[tuple[str, str]] = []
    dead_chain = {
        "Normalize Phone",
        "Build Dedup Filter",
        "Check Duplicate in Supabase",
        "Dedup Logic",
        "Is Duplicate?",
    }
    for n in w.get("nodes", []):
        blob = json.dumps(n.get("parameters", {}))
        for dead in dead_chain:
            if dead in blob and n["name"] not in dead_chain:
                stale_refs.append((n["name"], dead))

    issues: list[str] = []

    # Lead capture path
    lc_out = [
        l["node"]
        for br in con.get("Webhook - Lead Capture", {}).get("main", [[]])
        for l in (br or [])
    ]
    if lc_out != ["Dedup Lead Capture"]:
        issues.append(f"Webhook - Lead Capture out={lc_out} (expected Dedup Lead Capture)")

    dlc_out = [
        l["node"]
        for br in con.get("Dedup Lead Capture", {}).get("main", [[]])
        for l in (br or [])
    ]
    if "Normalize Phone" not in dlc_out:
        issues.append("Normalize Phone not wired after Dedup Lead Capture (phone 91-prefix skipped)")

    np_in = [
        src
        for src, outs in con.items()
        for br in outs.get("main", [])
        for l in br
        if l["node"] == "Normalize Phone"
    ]
    if not np_in:
        issues.append("Normalize Phone has NO incoming connection")

    np_out = [
        l["node"]
        for br in con.get("Normalize Phone", {}).get("main", [[]])
        for l in (br or [])
    ]
    if np_out == ["Build Dedup Filter"]:
        issues.append("Normalize Phone still feeds dead Build Dedup Filter chain")

    # Email comparison gate
    gate_in = [
        src
        for src, outs in con.items()
        for br in outs.get("main", [])
        for l in br
        if l["node"] == "Gate Email Comparison"
    ]
    if not gate_in:
        issues.append("Gate Email Comparison orphaned — hourly follow-up email branch broken")

    # Normalize Lead Data phone prefix
    nld = nodes.get("Normalize Lead Data", {})
    nld_code = (nld.get("parameters") or {}).get("jsCode", "")
    if "91" not in nld_code or "[ivvlyn] indian phone e164" not in nld_code:
        issues.append("Normalize Lead Data missing Indian 91-prefix normalization")

    disabled = [n["name"] for n in w["nodes"] if n.get("disabled")]

    return {
        "node_count": len(w.get("nodes", [])),
        "orphans": orphans,
        "dead_ends_count": len(dead_ends),
        "stale_refs": stale_refs,
        "issues": issues,
        "disabled": disabled,
        "lead_capture_chain": _trace(con, "Webhook - Lead Capture", 8),
    }


def _trace(con: dict, start: str, depth: int) -> list[str]:
    path = [start]
    cur = start
    for _ in range(depth):
        outs = con.get(cur, {}).get("main", [[]])
        if not outs or not outs[0]:
            break
        nxt = outs[0][0]["node"]
        path.append(nxt)
        cur = nxt
    return path


def main() -> None:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-audit-live.json")
    w = load_wf(path)
    r = audit(w)
    print(json.dumps(r, indent=2))
    if r["issues"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
