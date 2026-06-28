#!/usr/bin/env python3
"""Verify a candidate Interakt webhook HMAC secret against a live n8n execution."""

from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import os
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_env() -> None:
    p = ROOT / ".env.local"
    if not p.is_file():
        return
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def fetch_execution(exec_id: str) -> dict:
    base = os.environ["N8N_BASE_URL"].rstrip("/")
    key = os.environ["N8N_API_KEY"]
    url = f"{base}/api/v1/executions/{exec_id}?includeData=true"
    req = urllib.request.Request(url, headers={"X-N8N-API-KEY": key})
    with urllib.request.urlopen(req, timeout=90) as resp:
        return json.loads(resp.read().decode())


def extract_webhook_material(ex: dict) -> tuple[bytes, str]:
    runs = ((ex.get("data") or {}).get("resultData") or {}).get("runData") or {}
    wh = (runs.get("Webhook - Interakt Inbound") or [{}])[0]
    item = ((wh.get("data") or {}).get("main", [[]])[0] or [{}])[0]
    headers = (item.get("json") or {}).get("headers") or {}
    sig = str(
        headers.get("interakt-signature")
        or headers.get("Interakt-Signature")
        or ""
    ).strip()
    if not sig.startswith("sha256="):
        raise ValueError("execution missing Interakt-Signature header")
    bin_data = (item.get("binary") or {}).get("data") or {}
    raw_b64 = bin_data.get("data") if isinstance(bin_data, dict) else ""
    if raw_b64:
        return base64.b64decode(raw_b64), sig
    body = (item.get("json") or {}).get("body")
    if isinstance(body, dict):
        return json.dumps(body, separators=(",", ":")).encode(), sig
    if isinstance(body, str) and body.strip():
        return body.encode(), sig
    raise ValueError("execution missing webhook body")


def verify(secret: str, body: bytes, signature: str) -> bool:
    expected = signature.split("=", 1)[1]
    got = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return got == expected


def main() -> int:
    load_env()
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("secret", help="Candidate Interakt webhook secret (plain text)")
    ap.add_argument(
        "--execution-id",
        default="7489",
        help="n8n execution id with Interakt inbound webhook (default: 7489)",
    )
    args = ap.parse_args()
    if not os.environ.get("N8N_BASE_URL") or not os.environ.get("N8N_API_KEY"):
        print("Need N8N_BASE_URL and N8N_API_KEY in .env.local", file=sys.stderr)
        return 1
    ex = fetch_execution(args.execution_id)
    body, sig = extract_webhook_material(ex)
    ok = verify(args.secret.strip(), body, sig)
    print(f"execution={args.execution_id} body_bytes={len(body)} match={ok}")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
