#!/usr/bin/env python3
"""All SSP CTWA prefills must match Vaani engagement gate routing."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CFG = json.loads((ROOT / "ctwa-prefill-config.json").read_text(encoding="utf-8"))
MATCH_JS = ROOT / "ctwa-prefill-match.js"


def _node(fn: str, *args) -> dict:
    payload = json.dumps({"fn": fn, "args": args})
    script = (
        f"const m = require({json.dumps(str(MATCH_JS))});\n"
        f"const p = {payload};\n"
        "const fn = m[p.fn];\n"
        "console.log(JSON.stringify(fn(...p.args)));\n"
    )
    out = subprocess.check_output(["node", "-e", script], text=True).strip()
    return json.loads(out)


def test_all_exact_prefills_match() -> None:
    for entry in CFG:
        prefill = entry["prefill"]
        hit = _node("matchCtwaPrefill", prefill, CFG)
        assert hit, f"no match for exact prefill: {prefill!r}"
        assert hit["slug"] == entry["slug"], (prefill, hit)
        assert hit["project"] == entry["project"], (prefill, hit)


def test_new_three_projects_route_vaani() -> None:
    cases = [
        (
            "Interested in Riyasat Mahal, send me details #Riyasat Mahal",
            "riyasatmahal",
            "Riyasat Mahal",
        ),
        (
            "Interested in Maharaja, send me details #Maharaja",
            "maharaja",
            "Maharaja",
        ),
        (
            "Interested in Oracle city, send me details #Oracle city",
            "oraclecity",
            "Oracle city",
        ),
    ]
    for text, slug, project in cases:
        route = _node("routeCtwaGate", text, CFG, {"hasLead": False, "vaaniManaged": False})
        assert route["route"] == "lead_capture", route
        assert route["reason"] == "ctwa_allowlist", route
        assert route["match"]["slug"] == slug, route
        assert route["match"]["project"] == project, route

        reengage = _node("routeCtwaGate", text, CFG, {"hasLead": True, "vaaniManaged": True})
        assert reengage["route"] == "incoming_reply", reengage
        assert reengage["reason"] == "ctwa_reengagement_reply", reengage


def test_original_five_still_match() -> None:
    originals = [
        "Interested in One Street, send me details #onestreet",
        "Interested in The Grand Virasat, send me details #grandvirasat",
        "Interested in Marina, send me details #marina",
        "Interested in Miracle, send me details #miracle",
        "Interested in Luxuria, send me details #luxuria",
    ]
    for prefill in originals:
        route = _node("routeCtwaGate", prefill, CFG, {"hasLead": False, "vaaniManaged": False})
        assert route["route"] == "lead_capture", prefill
        assert route["reason"] == "ctwa_allowlist", prefill


def test_unknown_phone_not_ctwa() -> None:
    route = _node("routeCtwaGate", "Hi, random message", CFG, {"hasLead": False, "vaaniManaged": False})
    assert route["route"] == "silent"
    assert route["reason"] == "unknown_phone_not_ctwa"


def main() -> int:
    test_all_exact_prefills_match()
    test_new_three_projects_route_vaani()
    test_original_five_still_match()
    test_unknown_phone_not_ctwa()
    print(f"OK ctwa-allowlist ({len(CFG)} prefills)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
