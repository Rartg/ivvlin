#!/usr/bin/env python3
"""SSP projects: meta_form_ids format, form map, brochures, maps, broker flow."""

from __future__ import annotations

import importlib.util
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent
SSP_CLIENT = "370d4053-be24-4368-8f8b-68d8d9da4b03"

FORM_MAP = {
    "1690312332388156": ("singapore-miracle", "Singapore Miracle"),
    "1009602485346155": ("singapore-one-street", "Singapore One Street"),
    "1636882207608779": ("singapore-one-street", "Singapore One Street"),
    "1681127203135483": ("the-grand-virasat", "The Grand Virasat"),
    "26991139973912878": ("the-grand-riyasat", "The Grand Riyasat"),
    "1621185668972803": ("oracle-city", "Singapore Oracle City"),
    "2444429542702159": ("king-estate-maharaja", "King Estate Maharaja"),
    "1545979390490154": ("brokers-form", "Brokers Form"),
}

BROCHURE_FALLBACK = {
    "the-grand-riyasat": "https://drive.google.com/file/d/10V0nb7mi9mnvGTpxEMPl3rkB1d-NQzUI/view",
    "king-estate-maharaja": "https://drive.google.com/file/d/1SRzOvboNKWzffp4hXt4gwPgC8s3nYqRJ/view",
}

EXPECTED_SALESPERSON = {
    "the-grand-riyasat": ("Anil Sindhiya", "919893412663"),
    "king-estate-maharaja": ("Kamal Rathore", "917471106617"),
    "brokers-form": ("Pooja Joshi", "917471170193"),
}

RIYASAT_VIDEO = "https://youtu.be/NQK_E1APFAI"


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    p = REPO / ".env.local"
    if p.is_file():
        for line in p.read_text().splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"')
    env.setdefault("SUPABASE_URL", env.get("NEXT_PUBLIC_SUPABASE_URL", ""))
    env.setdefault("SUPABASE_SERVICE_KEY", env.get("SUPABASE_SERVICE_ROLE_KEY", ""))
    return env


def supabase_projects(env: dict[str, str]) -> list[dict]:
    url = (
        f"{env['SUPABASE_URL'].rstrip('/')}/rest/v1/projects"
        f"?client_id=eq.{SSP_CLIENT}&select=name,display_name,meta_form_ids,brochure_url,video_url,map_link,salesperson_name,salesperson_phone,is_active"
    )
    req = urllib.request.Request(
        url,
        headers={
            "apikey": env["SUPABASE_SERVICE_KEY"],
            "Authorization": f"Bearer {env['SUPABASE_SERVICE_KEY']}",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode())


def head_ok(url: str) -> bool:
    if not url:
        return False
    try:
        req = urllib.request.Request(url, method="HEAD")
        with urllib.request.urlopen(req, timeout=20) as resp:
            return 200 <= resp.status < 400
    except urllib.error.HTTPError as e:
        if e.code in (405, 403):
            try:
                req2 = urllib.request.Request(url, method="GET", headers={"Range": "bytes=0-0"})
                with urllib.request.urlopen(req2, timeout=20) as resp2:
                    return 200 <= resp2.status < 400
            except Exception:
                return False
        return False
    except Exception:
        return False


def test_meta_form_ids_format(projects: list[dict]) -> None:
    for p in projects:
        ids = p.get("meta_form_ids") or []
        assert isinstance(ids, list), f"{p['name']}: meta_form_ids must be text[] list"
        for fid in ids:
            assert re.fullmatch(r"\d+", str(fid)), f"{p['name']}: bad form id {fid!r}"


def test_form_map_matches_db(projects: list[dict]) -> None:
    db_by_form: dict[str, str] = {}
    for p in projects:
        for fid in p.get("meta_form_ids") or []:
            db_by_form[str(fid)] = p["name"]
    for fid, (slug, _display) in FORM_MAP.items():
        if fid not in db_by_form:
            continue  # legacy/alternate form id may exist only in JS fallback map
        assert db_by_form[fid] == slug, f"form {fid}: expected {slug}, got {db_by_form.get(fid)}"
    assert db_by_form.get("26991139973912878") == "the-grand-riyasat"
    assert db_by_form.get("2444429542702159") == "king-estate-maharaja"
    assert db_by_form.get("1545979390490154") == "brokers-form"


def test_new_projects_assets(projects: list[dict]) -> None:
    by_name = {p["name"]: p for p in projects}
    for slug in ("the-grand-riyasat", "king-estate-maharaja"):
        p = by_name[slug]
        brochure = p.get("brochure_url") or BROCHURE_FALLBACK[slug]
        assert brochure, f"{slug} missing brochure"
        assert head_ok(brochure), f"{slug} brochure URL not reachable: {brochure}"
        assert p.get("map_link"), f"{slug} missing map_link"
        assert head_ok(p["map_link"]), f"{slug} map not reachable"
        exp_name, exp_phone = EXPECTED_SALESPERSON[slug]
        assert p.get("salesperson_name") == exp_name, f"{slug} SP name"
        phone = re.sub(r"\D", "", str(p.get("salesperson_phone") or ""))
        assert phone.endswith(exp_phone[-10:]), f"{slug} SP phone expected {exp_phone}, got {p.get('salesperson_phone')}"

    riyasat = by_name["the-grand-riyasat"]
    assert RIYASAT_VIDEO in (riyasat.get("video_url") or ""), "Riyasat must have YouTube video in DB"
    assert not (by_name["king-estate-maharaja"].get("video_url") or "").strip(), "Maharaja has no video"

    broker = by_name["brokers-form"]
    assert broker.get("meta_form_ids") == ["1545979390490154"]
    assert not broker.get("brochure_url"), "brokers-form should not have brochure"
    b_name, b_phone = EXPECTED_SALESPERSON["brokers-form"]
    assert broker.get("salesperson_name") == b_name
    assert re.sub(r"\D", "", str(broker.get("salesperson_phone") or "")).endswith(b_phone[-10:])


def test_broker_meta_lead_suppressed_in_templates() -> None:
    tpl = (ROOT / "patch_whatsapp_templates.py").read_text(encoding="utf-8")
    assert "ivvIsBrokerLead" in tpl
    assert "wa_broker_meta_lead_suppressed" in tpl


def test_broker_suppressed_in_welcome_prompt() -> None:
    wft = (ROOT / "patch_welcome_first_touch.py").read_text(encoding="utf-8")
    assert "isBrokerLead(lead, bm)" in wft
    assert "return [];" in wft


def test_workflow_patches() -> None:
    wf_path = REPO / ".wf-in.json"
    if not wf_path.is_file():
        wf_path = Path("/tmp/wf-live.json")
    if not wf_path.is_file():
        print("SKIP workflow patch check (no wf json)")
        return
    deploy = importlib.util.spec_from_file_location(
        "deploy", ROOT / "deploy-natural-vaani-reply.py"
    )
    assert deploy and deploy.loader
    mod = importlib.util.module_from_spec(deploy)
    deploy.loader.exec_module(mod)
    meta = importlib.util.spec_from_file_location(
        "meta", ROOT / "patch_meta_webhook_verify.py"
    )
    assert meta and meta.loader
    meta_mod = importlib.util.module_from_spec(meta)
    meta.loader.exec_module(meta_mod)
    w = json.loads(wf_path.read_text(encoding="utf-8"))
    w = json.loads(json.dumps(w))
    mod.patch_normalize_lead_data_context(w)
    mod.patch_budget_matcher_project_list(w)
    enrich = importlib.util.spec_from_file_location(
        "enrich", ROOT / "patch_persist_budget_enrich.py"
    )
    assert enrich and enrich.loader
    enrich_mod = importlib.util.module_from_spec(enrich)
    enrich.loader.exec_module(enrich_mod)
    enrich_mod.patch_persist_budget_enrich(w)
    meta_mod.patch_meta_webhook_verify(w)
    tpl = importlib.util.spec_from_file_location(
        "tpl", ROOT / "patch_whatsapp_templates.py"
    )
    assert tpl and tpl.loader
    tpl_mod = importlib.util.module_from_spec(tpl)
    tpl.loader.exec_module(tpl_mod)
    tpl_mod.patch_whatsapp_templates(w)

    leadgen = next(n for n in w["nodes"] if n["name"] == "Process Meta Leadgen")["parameters"]["jsCode"]
    assert "meta leadgen v5 supabase-slug-broker" in leadgen
    assert "26991139973912878" in leadgen
    assert "the-grand-riyasat" in leadgen

    bm = next(n for n in w["nodes"] if n["name"] == "Budget Matcher")["parameters"]["jsCode"]
    assert "budget matcher ctwa video v8 organic-greeting" in bm
    assert "metaResolveProjectSlugFromFormId" in bm
    assert "meta_project_unresolved" in bm
    assert "the-grand-riyasat" in bm
    assert "metaGeneralSalesPhone" in bm
    assert "meta_project_unresolved" in bm

    send = next(n for n in w["nodes"] if n["name"] == "Send WhatsApp to Lead")
    body = str((send.get("parameters") or {}).get("jsonBody") or "")
    assert "wa_broker_meta_lead_suppressed" in body
    assert "ivvIsMetaProjectUnresolved" in body
    assert "Enrich Lead - Budget Match" in {n.get("name") for n in w["nodes"]}


def main() -> None:
    env = load_env()
    if not env.get("SUPABASE_URL") or not env.get("SUPABASE_SERVICE_KEY"):
        raise SystemExit("Missing SUPABASE_URL / SUPABASE_SERVICE_KEY in .env.local")

    projects = supabase_projects(env)
    test_meta_form_ids_format(projects)
    test_form_map_matches_db(projects)
    test_new_projects_assets(projects)
    test_broker_meta_lead_suppressed_in_templates()
    test_broker_suppressed_in_welcome_prompt()
    test_workflow_patches()

    import subprocess

    subprocess.check_call([sys.executable, str(ROOT / "test-meta-lead-ingest.py")])

    print("OK ssp-project-assets-meta (DB + assets + workflow + ingest)")


if __name__ == "__main__":
    main()
