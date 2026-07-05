#!/usr/bin/env python3
"""Meta Lead Form ingestion tests — form_id map, junk yes/no, field inference."""

from __future__ import annotations

import importlib.util
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent


def _load(path: Path, name: str):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def load_workflow() -> dict:
    for p in (Path("/tmp/wf-live.json"), REPO / ".wf-in.json"):
        if p.is_file():
            return json.loads(p.read_text(encoding="utf-8"))
    raise SystemExit("No workflow JSON")


def apply_patches(w: dict) -> dict:
    deploy = _load(ROOT / "deploy-natural-vaani-reply.py", "deploy")
    followup = _load(ROOT / "patch_followup_whatsapp_only.py", "followup")
    meta = _load(ROOT / "patch_meta_webhook_verify.py", "meta")
    tpl = _load(ROOT / "patch_whatsapp_templates.py", "tpl")
    w = json.loads(json.dumps(w))
    deploy.patch_normalize_lead_data_context(w)
    deploy.patch_budget_matcher_project_list(w)
    meta.patch_meta_webhook_verify(w)
    tpl.patch_whatsapp_templates(w)
    followup.patch_followup_whatsapp_only(w)
    return w


GARBAGE = re.compile(
    r"^(yes|no|true|false|y|n|ok|okay|na|n/a|none|shop|shops|flat|flats|showroom|showrooms|"
    r"commercial|apartment|apartments|office|offices|retail|plot|plots|indore|city)$"
)

FORM_MAP = {
    "1690312332388156": "Singapore Miracle",
    "1009602485346155": "Singapore One Street",
    "1636882207608779": "Singapore One Street",
    "1681127203135483": "The Grand Virasat",
    "26991139973912878": "The Grand Riyasat",
    "1621185668972803": "Singapore Oracle City",
    "2444429542702159": "King Estate Maharaja",
    "1545979390490154": "Brokers Form",
}


def norm_field_name(s: str) -> str:
    return re.sub(r"\s+", " ", str(s or "").lower().replace("_", " ")).strip()


def field_val(fields: list[dict], names: list[str]) -> str:
    wants = [norm_field_name(n) for n in names]
    for f in fields:
        n = norm_field_name(f.get("name", ""))
        for want in wants:
            if n == want or want in n or n in want:
                vals = f.get("values") or []
                if vals:
                    return str(vals[0]).strip()
    return ""


def is_garbage(s: str) -> bool:
    t = re.sub(r"[^a-z0-9]+", " ", str(s or "").lower()).strip()
    return not t or bool(GARBAGE.match(t))


def infer_from_fields(fields: list[dict]) -> str:
    hay = " ".join(
        norm_field_name(f.get("name", "")) + " " + str((f.get("values") or [""])[0])
        for f in fields
    ).lower()
    hay = re.sub(r"[^a-z0-9]+", " ", hay)
    if re.search(r"grand\s*riyasat|riyasat", hay) and not re.search(r"maharaja|king\s*estate", hay):
        return "The Grand Riyasat"
    if re.search(r"king\s*estate|maharaja", hay):
        return "King Estate Maharaja"
    if re.search(r"broker|channel\s*partner", hay):
        return "Brokers Form"
    if re.search(r"navlakha", hay) and re.search(r"\b(shop|shops|commercial)\b", hay):
        return "Singapore Miracle"
    if re.search(r"\bmiracle\b|navlakha", hay):
        return "Singapore Miracle"
    if re.search(r"\b(showroom|showrooms|shop|shops|commercial)\b", hay):
        return "Singapore One Street"
    if re.search(r"one\s*street|onestreet", hay):
        return "Singapore One Street"
    if re.search(r"marina", hay) and not re.search(r"miracle", hay):
        return "Singapore Marina"
    return ""


def resolve_meta_project(form_id: str, fields: list[dict]) -> str:
    fid = str(form_id or "").strip()
    if fid in FORM_MAP:
        return FORM_MAP[fid]
    raw = field_val(
        fields,
        ["project", "property", "which project", "interested_in", "preferred_project"],
    )
    if not is_garbage(raw):
        return raw
    return infer_from_fields(fields)


def simulate_normalize(body: dict) -> dict:
    def clean(v) -> str:
        return str(v or "").strip()

    item = body
    inner = body.get("body") if isinstance(body.get("body"), dict) else {}
    project = clean(
        item.get("primary_project_name")
        or item.get("project")
        or inner.get("primary_project_name")
        or inner.get("project")
    )
    return {
        "name": clean(item.get("name") or inner.get("name") or "Unknown"),
        "phone": clean(item.get("phone") or inner.get("phone")),
        "source": clean(item.get("source") or inner.get("source")),
        "primary_project_name": project,
        "property_interest": clean(item.get("property_interest") or inner.get("property_interest") or project),
        "form_id": clean(item.get("form_id") or inner.get("form_id") or ""),
        "form_kind": clean(item.get("form_kind") or inner.get("form_kind") or item.get("extra", {}).get("form_kind") or ""),
        "project_slug": clean(item.get("project_slug") or inner.get("project_slug") or ""),
    }


def test_form_id_one_street() -> None:
    fields = [
        {"name": "full_name", "values": ["Harshit"]},
        {"name": "phone_number", "values": ["6265447844"]},
        {"name": "interested_in", "values": ["showroom"]},
    ]
    assert resolve_meta_project("1009602485346155", fields) == "Singapore One Street"


def test_yes_no_ignored_miracle_inferred() -> None:
    fields = [
        {"name": "full_name", "values": ["Priya"]},
        {"name": "interested_in", "values": ["yes"]},
        {"name": "Near Navlakha?", "values": ["Yes"]},
        {"name": "Property type?", "values": ["Shops"]},
    ]
    assert resolve_meta_project("", fields) == "Singapore Miracle"


def test_miracle_form_id() -> None:
    fields = [{"name": "interested_in", "values": ["yes"]}]
    assert resolve_meta_project("1690312332388156", fields) == "Singapore Miracle"


def test_oracle_form_id() -> None:
    assert resolve_meta_project("1621185668972803", []) == "Singapore Oracle City"


def test_riyasat_form_id_not_virasat() -> None:
    fields = [{"name": "interested_in", "values": ["yes"]}]
    assert resolve_meta_project("26991139973912878", fields) == "The Grand Riyasat"


def test_maharaja_form_id() -> None:
    assert resolve_meta_project("2444429542702159", []) == "King Estate Maharaja"


def test_broker_form_id() -> None:
    fields = [{"name": "interested_in", "values": ["commercial"]}]
    assert resolve_meta_project("1545979390490154", fields) == "Brokers Form"


def test_showroom_does_not_override_form_id() -> None:
    fields = [{"name": "interested_in", "values": ["showroom"]}]
    assert resolve_meta_project("26991139973912878", fields) == "The Grand Riyasat"


def test_normalize_keeps_form_id() -> None:
    norm = simulate_normalize(
        {
            "source": "meta_lead_form",
            "name": "Test",
            "phone": "919988776655",
            "form_id": "1690312332388156",
            "primary_project_name": "Singapore Miracle",
            "property_interest": "Shops",
        }
    )
    assert norm["form_id"] == "1690312332388156"
    assert norm["primary_project_name"] == "Singapore Miracle"
    assert norm["property_interest"] == "Shops"


def test_normalize_broker_fields() -> None:
    norm = simulate_normalize(
        {
            "source": "meta_lead_form",
            "form_id": "1545979390490154",
            "form_kind": "brokers",
            "project_slug": "brokers-form",
            "primary_project_name": "Brokers Form",
        }
    )
    assert norm["form_kind"] == "brokers"
    assert norm["project_slug"] == "brokers-form"


def test_workflow_meta_nodes(w: dict) -> None:
    names = {n.get("name") for n in w.get("nodes", [])}
    for required in (
        "Meta Webhook",
        "Process Meta Leadgen",
        "Forward Meta Lead Capture",
        "Webhook - Lead Capture",
        "Normalize Lead Data",
        "Budget Matcher",
    ):
        assert required in names, f"missing node {required}"

    js = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Process Meta Leadgen")
    assert "meta leadgen v5 supabase-slug-broker" in js
    assert "26991139973912878" in js
    assert "the-grand-riyasat" in js
    assert "metaResolveProjectFromLeadForm" in js

    bm = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Budget Matcher")
    assert "metaResolveProjectSlugFromFormId" in bm
    assert "budget matcher ctwa video v8 organic-greeting" in bm
    assert "meta_project_unresolved" in bm
    assert "!isMetaLeadForm" in bm

    nld = next(n["parameters"]["jsCode"] for n in w["nodes"] if n["name"] == "Normalize Lead Data")
    assert "meta form_id passthrough" in nld

    send = next(n for n in w["nodes"] if n["name"] == "Send WhatsApp to Lead")
    body = str((send.get("parameters") or {}).get("jsonBody") or "")
    assert "ivvIsMetaProjectUnresolved" in body
    assert "wa_broker_meta_lead_suppressed" in body


def main() -> None:
    w = apply_patches(load_workflow())
    test_form_id_one_street()
    test_yes_no_ignored_miracle_inferred()
    test_miracle_form_id()
    test_oracle_form_id()
    test_riyasat_form_id_not_virasat()
    test_maharaja_form_id()
    test_broker_form_id()
    test_showroom_does_not_override_form_id()
    test_normalize_keeps_form_id()
    test_normalize_broker_fields()
    test_workflow_meta_nodes(w)
    print("OK meta-lead-ingest tests (form_id map + inference + broker)")


if __name__ == "__main__":
    main()
