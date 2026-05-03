#!/usr/bin/env python3
"""Merge Parse Enhanced Reply + Stage Calculator patches into n8n workflow export."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FRESH = Path("/tmp/n8n-workflow-fresh.json")
PARSE_FILE = ROOT / "scripts" / "parse-enhanced-reply-minimal.js"
OUT = Path("/tmp/n8n-workflow-deploy.json")


def main() -> None:
    parse_js = PARSE_FILE.read_text(encoding="utf-8")
    w = json.loads(FRESH.read_text(encoding="utf-8"))

    needle = """// Hard overrides
if (signals.remove_requested || signals.spam_or_abuse) nextStage = 'blocked';
if (intent === 'not_interested' && signals.not_interested) nextStage = 'lost';

// brochure_sent"""

    insert = """// Hard overrides
if (signals.remove_requested || signals.spam_or_abuse) nextStage = 'blocked';
if (intent === 'not_interested' && signals.not_interested) nextStage = 'lost';

// Fast-path site visit: booking intent should create a site_visits row (day/time substeps often never complete in chat).
if (signals.site_visit_requested && nextStage !== 'blocked' && nextStage !== 'lost') {
  nextStage = 'site_visit_booked';
}

// brochure_sent"""

    for n in w["nodes"]:
        if n.get("name") == "Parse Enhanced Reply":
            n["parameters"]["jsCode"] = parse_js
        if n.get("name") == "Stage Calculator":
            c = n["parameters"]["jsCode"]
            if needle not in c:
                raise SystemExit("Stage Calculator needle not found — workflow format changed")
            n["parameters"]["jsCode"] = c.replace(needle, insert)

    # n8n public API rejects read-only keys on PUT; settings must be minimal (see API validation).
    slim = {
        "name": w["name"],
        "nodes": w["nodes"],
        "connections": w.get("connections"),
        "staticData": w.get("staticData"),
        "settings": {"executionOrder": (w.get("settings") or {}).get("executionOrder", "v1")},
    }
    OUT.write_text(json.dumps(slim), encoding="utf-8")
    print(f"Wrote {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
