#!/usr/bin/env python3
"""Python runner for CTWA assets + Zoho tests."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def main() -> int:
    steps = [
        ["node", str(ROOT / "test-ctwa-assets-budget.mjs")],
        ["python3", str(ROOT / "test-ctwa-allowlist.py")],
        ["python3", str(ROOT / "test-zoho-ctwa-enrich.py")],
        ["node", str(ROOT / "test-vaani-new-projects.mjs")],
    ]
    for cmd in steps:
        print(f"--- {' '.join(cmd)} ---")
        subprocess.check_call(cmd, cwd=ROOT)
    print("OK ctwa-maharaja-oracle battery")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
