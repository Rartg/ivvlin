#!/usr/bin/env python3
import json
import re
import sys
from pathlib import Path

w = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
for n in w["nodes"]:
    jb = n.get("parameters", {}).get("jsonBody", "")
    if not isinstance(jb, str) or not jb.strip():
        continue
    name = n.get("name", "")
    if "Route By '" in jb or re.search(r"\$\(['\"]Route By\s*['\"]\s*\+", jb):
        print("BROKEN_ROUTE", name)
    if jb.count("JSON.stringify(") > 1 and "JSON.stringify(JSON.stringify" in jb.replace(" ", ""):
        print("DOUBLE_WRAP", name)
