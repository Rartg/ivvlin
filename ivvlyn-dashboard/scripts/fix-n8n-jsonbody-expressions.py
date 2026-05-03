#!/usr/bin/env python3
"""
n8n rejects object-literal expressions like `={{ {"messaging_product": ...} }}` with
'invalid syntax'. Wrap the inner expression with JSON.stringify(...) so the HTTP Request
node receives valid JSON.

Usage:
  python3 scripts/fix-n8n-jsonbody-expressions.py /tmp/wf-now.json > /tmp/wf-fixed.json
"""

import json
import sys
from pathlib import Path


def fix_expression_string(s: str) -> str:
    if not isinstance(s, str):
        return s
    prefix = "={{ "
    suffix = " }}"
    if not (s.startswith(prefix) and s.endswith(suffix)):
        return s
    inner = s[len(prefix) : -len(suffix)].strip()
    # Only touch WhatsApp Graph-style payloads (avoid unrelated {{ }} expressions)
    if not inner.startswith("{") or '"messaging_product"' not in inner:
        return s
    if inner.startswith("JSON.stringify("):
        return s
    return prefix + "JSON.stringify(" + inner + ")" + suffix


def relax_n8n_double_braces_jsonbody(s: str) -> str:
    """n8n treats `}}` as end of ={{ }} — break pairs inside JSON.stringify with spaces."""
    if not isinstance(s, str) or "JSON.stringify" not in s:
        return s
    out = s
    for _ in range(24):
        nxt = out.replace("}})", "} } )")
        if nxt == out:
            break
        out = nxt
    return out


def walk(obj):
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if k == "jsonBody" and isinstance(v, str):
                out[k] = relax_n8n_double_braces_jsonbody(fix_expression_string(v))
            else:
                out[k] = walk(v)
        return out
    if isinstance(obj, list):
        return [walk(x) for x in obj]
    return obj


def main() -> None:
    p = Path(sys.argv[1])
    w = json.loads(p.read_text(encoding="utf-8"))
    w = walk(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
