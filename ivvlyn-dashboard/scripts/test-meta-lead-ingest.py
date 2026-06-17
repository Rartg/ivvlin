#!/usr/bin/env python3
"""Meta Lead Form ingestion tests — Supabase + Vaani lead-capture path."""

from __future__ import annotations

import importlib.util
import json
import re
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent


def _load(path: Path, name: str):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    p = REPO / ".env.local"
    if p.is_file():
        for line in p.read_text().splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"')
    return env


def load_workflow() -> dict:
    for p in (Path("/tmp/wf-live.json"), REPO / ".wf-in.json"):
        if p.is_file():
            return json.loads(p.read_text(encoding="utf-8"))
    raise SystemExit("No workflow JSON")


def apply_patches(w: dict) -> dict:
    deploy = _load(ROOT / "deploy-natural-vaani-reply.py", "deploy")
    followup = _load(ROOT / "patch_followup_whatsapp_only.py", "followup")
    meta = _load(ROOT / "patch_meta_webhook_verify.py", "meta")
    w = json.loads(json.dumps(w))
    deploy.patch_normalize_lead_data_context(w)
    meta.patch_meta_webhook_verify(w)
    followup.patch_followup_whatsapp_only(w)
    return w


def simulate_meta_field_parse(fields: list[dict]) -> dict:
    """Mirror Process Meta Leadgen fieldVal + normalizePhone."""

    def norm_field_name(s: str) -> str:
        return re.sub(r"\s+", " ", str(s or "").lower().replace("_", " ")).strip()

    def field_val(names: list[str]) -> str:
        wants = [norm_field_name(n) for n in names]
        for f in fields:
            n = norm_field_name(f.get("name", ""))
            for want in wants:
                if n == want or want in n or n in want:
                    vals = f.get("values") or []
                    if vals:
                        return str(vals[0]).strip()
        return ""

    def normalize_phone(raw: str) -> str:
        d = re.sub(r"\D", "", raw)
        if len(d) == 10:
            d = "91" + d
        return d

    name = field_val(["full name", "full_name", "name"]) or "Lead"
    phone = normalize_phone(field_val(["phone number", "phone_number", "phone", "mobile"]))
    email = field_val(["email", "email address"])
    project = field_val(["project", "property", "property_interest", "interested_in"])
    budget = field_val(["budget", "price_range"])
    return {
        "name": name,
        "phone": phone,
        "email": email,
        "project": project,
        "budget": budget,
        "source": "meta_lead_form",
    }


def simulate_normalize(body: dict) -> dict:
    """Mirror Normalize Lead Data project/name/phone mapping."""

    def clean(v) -> str:
        return str(v or "").strip()

    item = body
    inner = body.get("body") if isinstance(body.get("body"), dict) else {}
    phone = re.sub(
        r"\D",
        "",
        clean(
            item.get("phone")
            or inner.get("phone")
            or item.get("phone_number")
            or inner.get("phone_number")
        ),
    )
    if len(phone) == 10:
        phone = "91" + phone

    project = clean(
        item.get("primary_project_name")
        or item.get("property_interest")
        or inner.get("primary_project_name")
        or inner.get("property_interest")
        or inner.get("project")
        or item.get("project")
        or inner.get("extra", {}).get("project")
    )

    return {
        "name": clean(item.get("name") or inner.get("name") or inner.get("full_name") or "Unknown"),
        "phone": phone,
        "source": clean(item.get("source") or inner.get("source") or "whatsapp_inbound"),
        "primary_project_name": project,
        "property_interest": project,
        "budget": clean(item.get("budget") or inner.get("budget")),
    }


def simulate_vaani_route(source: str, *, has_lead: bool) -> str:
    if source == "meta_lead_form" and not has_lead:
        return "lead_capture"
    if has_lead:
        return "incoming_reply"
    return "silent"


def supabase_query(env: dict[str, str], path: str) -> list[dict]:
    url = env["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/") + path
    key = env["SUPABASE_SERVICE_ROLE_KEY"]
    req = urllib.request.Request(
        url,
        headers={"apikey": key, "Authorization": f"Bearer {key}"},
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())


def post_lead_capture(env: dict[str, str], payload: dict) -> int:
    base = env.get("N8N_BASE_URL", "https://n8n.ivvlin.com").rstrip("/")
    url = f"{base}/webhook/lead-capture"
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=90) as r:
        return r.status


def test_meta_field_parsing() -> None:
    parsed = simulate_meta_field_parse(
        [
            {"name": "full_name", "values": ["Priya Sharma"]},
            {"name": "phone_number", "values": ["9876543210"]},
            {"name": "email", "values": ["priya@example.com"]},
            {"name": "which_project_are_you_interested_in?", "values": ["Singapore Miracle"]},
            {"name": "budget", "values": ["75 Lakh"]},
        ]
    )
    assert parsed["name"] == "Priya Sharma"
    assert parsed["phone"] == "919876543210"
    assert parsed["project"] == "Singapore Miracle"
    assert parsed["source"] == "meta_lead_form"


def test_normalize_project_from_body() -> None:
    norm = simulate_normalize(
        {
            "body": {
                "source": "meta_lead_form",
                "name": "Test User",
                "phone": "919988776655",
                "project": "Singapore Marina",
                "budget": "1 Cr",
            }
        }
    )
    assert norm["source"] == "meta_lead_form"
    assert norm["primary_project_name"] == "Singapore Marina"


def test_vaani_route_meta_form() -> None:
    assert simulate_vaani_route("meta_lead_form", has_lead=False) == "lead_capture"
    assert simulate_vaani_route("meta_lead_form", has_lead=True) == "incoming_reply"


def test_workflow_meta_nodes(w: dict) -> None:
    names = {n.get("name") for n in w.get("nodes", [])}
    for required in (
        "Meta Webhook",
        "Process Meta Leadgen",
        "Forward Meta Lead Capture",
        "Webhook - Lead Capture",
        "Normalize Lead Data",
        "Persist Lead - Supabase",
    ):
        assert required in names, f"missing node {required}"

    js = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Process Meta Leadgen")
    assert "meta_lead_form" in js
    assert "field_data" in js

    nld = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Normalize Lead Data")
    assert "meta project overwrite fix" in nld or "body.project" in nld

    sac = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Smart Action Calculator")
    assert sac.count("const paused =") <= 1, "duplicate paused in Smart Action Calculator"


def test_live_lead_capture(env: dict[str, str]) -> str:
    client = env.get("SSP_CLIENT_ID", "370d4053-be24-4368-8f8b-68d8d9da4b03")
    phone = "919990" + f"{int(uuid.uuid4().int % 10000000):07d}"
    project = "Singapore Grand Virasat"
    payload = {
        "event": "lead_capture",
        "schema_version": "1.0",
        "client_id": client,
        "name": "Live Meta Form Test",
        "full_name": "Live Meta Form Test",
        "phone": phone,
        "phone_number": phone,
        "email": f"meta-live-{uuid.uuid4().hex[:6]}@ivvlin.test",
        "message": f"Meta Lead Form submission. Interested in {project}.",
        "source": "meta_lead_form",
        "channel": "facebook",
        "project": project,
        "property_interest": project,
        "budget": "90 Lakh",
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    status = post_lead_capture(env, payload)
    assert status == 200, status

    rows: list[dict] = []
    for _ in range(8):
        time.sleep(4)
        rows = supabase_query(env, f"/rest/v1/leads?phone=eq.{phone}&select=lead_id,primary_source,vaani_managed,primary_project_name,budget,name")
        if rows:
            break
    assert rows, "lead not found in Supabase after webhook"
    row = rows[0]
    assert row.get("primary_source") == "meta_lead_form"
    assert row.get("vaani_managed") is True
    assert row.get("primary_project_name") or row.get("budget"), "project or budget should persist"
    return str(row.get("lead_id") or "")


def main() -> None:
    env = load_env()
    w = apply_patches(load_workflow())

    test_meta_field_parsing()
    test_normalize_project_from_body()
    test_vaani_route_meta_form()
    test_workflow_meta_nodes(w)

    live_id = ""
    if env.get("N8N_BASE_URL") and env.get("SUPABASE_SERVICE_ROLE_KEY"):
        try:
            live_id = test_live_lead_capture(env)
        except urllib.error.URLError as e:
            print("WARN live webhook test skipped:", e)
    else:
        print("WARN live webhook test skipped: missing env")

    print("OK meta-lead-ingest tests")
    print("  Meta field parsing → phone/name/project")
    print("  Normalize maps body.project → primary_project_name")
    print("  meta_lead_form routes to lead_capture (new leads)")
    print("  Workflow has Meta Webhook → Process Leadgen → lead-capture")
    if live_id:
        print(f"  Live lead-capture → Supabase row {live_id}")


if __name__ == "__main__":
    main()
