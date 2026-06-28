#!/usr/bin/env python3
"""Unit tests for CTWA project → display name resolver."""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
JS = (ROOT / "ctwa_project_resolve.js").read_text(encoding="utf-8")


def _extract_fn() -> str:
    m = re.search(r"function resolveCtwaProjectDisplay\(lead\) \{[\s\S]+\n\}", JS)
    assert m, "resolver function missing"
    return m.group(0)


def _run(lead: dict) -> str:
    import subprocess

    payload = __import__("json").dumps(lead)
    script = _extract_fn() + f"\nconst lead = {payload};\nconsole.log(resolveCtwaProjectDisplay(lead));\n"
    out = subprocess.check_output(["node", "-e", script], text=True).strip()
    return out


def main() -> int:
    assert _run({"message": "Interested in Miracle, send me details #miracle"}) == "Singapore Miracle"
    assert _run({"message": "Interested in One Street, send me details #onestreet"}) == "Singapore One Street"
    assert _run({"message": "Interested  Miracle, send me details #miracle."}) == "Singapore Miracle"
    assert _run({"message": "Interested in Grand Riyasat, send details #grandriyasat"}) == "Riyasat Mahal"
    assert _run({"message": "Interested in King Estate Maharaja #maharaja"}) == "Maharaja"
    assert _run({"message": "Intrested in Riyasat Mahal #Riyasat Mahal"}) == "Riyasat Mahal"
    assert _run({"message": "Intrested in Oracle city #Oracle city"}) == "Oracle City"
    assert _run({"message": "Super Corridor Riyasat plots rate?"}) == "Riyasat Mahal"
    assert _run({"message": "King Estate Maharaja 1000 sqft"}) == "Maharaja"
    assert _run({"primary_project_name": "Marina"}) == "Singapore Marina"
    assert _run({"primary_project_name": "yes", "message": "Grand Riyasat brochure"}) == "Riyasat Mahal"
    assert _run({"primary_project_name": "Riyasat Mahal", "message": "hi"}) == "Riyasat Mahal"
    assert _run({"message": "Grand Virasat township"}) == "The Grand Virasat"
    assert _run({"message": "hi"}) == ""
    print("OK ctwa project resolve")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
