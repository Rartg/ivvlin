#!/usr/bin/env python3
"""Replay a stored Interakt webhook (raw body + signature) to Zoho via n8n."""

from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import urllib.error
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


def fetch_executions(limit: int = 80) -> list[dict]:
    base = os.environ["N8N_BASE_URL"].rstrip("/")
    key = os.environ["N8N_API_KEY"]
    wf = os.environ["N8N_WORKFLOW_ID"]
    url = f"{base}/api/v1/executions?workflowId={wf}&limit={limit}&includeData=true"
    req = urllib.request.Request(url, headers={"X-N8N-API-KEY": key})
    with urllib.request.urlopen(req, timeout=120) as resp:
        return json.loads(resp.read().decode()).get("data", [])


def material_from_execution(ex: dict, phone_hint: str) -> dict | None:
    blob = json.dumps(ex)
    if phone_hint and phone_hint not in blob.replace(" ", ""):
        return None
    runs = ((ex.get("data") or {}).get("resultData") or {}).get("runData") or {}
    prep = (runs.get("Prep Zoho Forward") or [{}])[0]
    pj = ((prep.get("data") or {}).get("main", [[]])[0] or [{}])[0].get("json") or {}
    body = str(pj.get("zoho_original_body") or pj.get("zoho_body") or "")
    sig = str(pj.get("zoho_original_signature") or pj.get("interakt_signature") or "")
    project = str(pj.get("ivvlyn_project") or "")
    if not (body and sig.startswith("sha256=")):
        wh = (runs.get("Webhook - Interakt Inbound") or [{}])[0]
        item = ((wh.get("data") or {}).get("main", [[]])[0] or [{}])[0]
        headers = (item.get("json") or {}).get("headers") or {}
        sig = str(
            headers.get("interakt-signature") or headers.get("Interakt-Signature") or ""
        )
        bin_data = (item.get("binary") or {}).get("data") or {}
        raw_b64 = bin_data.get("data") if isinstance(bin_data, dict) else ""
        if raw_b64:
            body = base64.b64decode(raw_b64).decode()
        else:
            body_obj = (item.get("json") or {}).get("body")
            body = json.dumps(body_obj, separators=(",", ":")) if isinstance(body_obj, dict) else ""
    if not (body and sig.startswith("sha256=")):
        return None
    return {
        "execution_id": ex.get("id"),
        "started_at": ex.get("startedAt"),
        "body_str": body,
        "interakt_signature": sig,
        "project": project,
    }


def post_backfill(material: dict, *, lead_id: str, name: str, phone: str) -> dict:
    base = os.environ["N8N_BASE_URL"].rstrip("/")
    payload = {
        "lead_id": lead_id,
        "name": name,
        "phone": phone,
        "project": material.get("project") or "",
        "body_str": material["body_str"],
        "interakt_signature": material["interakt_signature"],
        "replay_execution_id": material.get("execution_id"),
    }
    url = base + "/webhook/zoho-lead-backfill"
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        method="POST",
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        raw = resp.read().decode()
        out = json.loads(raw) if raw.strip() else {}
        zr = out.get("zoho_response") or out
        ok = bool(out.get("ok"))
        if isinstance(zr, dict) and zr.get("message") == "Invalid webhook signature":
            ok = False
        return {**payload, "ok": ok, "zoho_response": zr}


def main() -> int:
    load_env()
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--phone", required=True, help="Phone digits to find in n8n execution")
    ap.add_argument("--lead-id", default="")
    ap.add_argument("--name", default="WhatsApp Lead")
    ap.add_argument("--execution-id", default="", help="Optional explicit execution id")
    args = ap.parse_args()
    phone = "".join(c for c in args.phone if c.isdigit())
    if not os.environ.get("N8N_BASE_URL"):
        print("Need N8N_BASE_URL in .env.local", file=sys.stderr)
        return 1

    material = None
    if args.execution_id:
        base = os.environ["N8N_BASE_URL"].rstrip("/")
        key = os.environ["N8N_API_KEY"]
        url = f"{base}/api/v1/executions/{args.execution_id}?includeData=true"
        ex = json.loads(
            urllib.request.urlopen(
                urllib.request.Request(url, headers={"X-N8N-API-KEY": key}), timeout=90
            ).read().decode()
        )
        material = material_from_execution(ex, phone)
    else:
        for ex in fetch_executions():
            material = material_from_execution(ex, phone)
            if material:
                break

    if not material:
        print(f"No Interakt execution with signature found for phone {phone}", file=sys.stderr)
        return 1

    print(
        f"Replaying execution {material['execution_id']} "
        f"(project={material.get('project') or 'n/a'})...",
        flush=True,
    )
    try:
        result = post_backfill(
            material,
            lead_id=args.lead_id or f"replay-{material['execution_id']}",
            name=args.name,
            phone=phone,
        )
    except urllib.error.HTTPError as e:
        print(e.read().decode()[:400], file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2))
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
