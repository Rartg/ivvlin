#!/usr/bin/env python3
"""
Exhaustive Interakt template validation for SSP Vaani go-live.

- Local: param counts, sanitization, placeholder URL rejection
- Live (optional): POST each template to Interakt API using INTERAKT_TEST_PHONE only
  (never real lead numbers — set INTERAKT_TEST_PHONE in .env.local)

Usage:
  python3 scripts/test-all-interakt-templates.py           # local only
  INTERAKT_LIVE_TEMPLATE_TEST=1 python3 scripts/test-all-interakt-templates.py
"""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent

# ---------------------------------------------------------------------------
# Mirror production ivvTplSanitize / ivvIsRealBrochureUrl
# ---------------------------------------------------------------------------

def tpl_sanitize(v: object) -> str:
    s = str(v if v is not None else "")
    s = re.sub(r"[\t\r\n]+", " ", s)
    s = re.sub(r" {3,}", "  ", s)
    return s.strip()[:1024]


def is_real_brochure_url(u: str) -> bool:
    s = str(u or "").strip().lower()
    if len(s) < 12 or not s.startswith(("http://", "https://")):
        return False
    if re.search(
        r"example\.com|example\.org|placeholder|your[-_ ]?brochure|sample[-_ ]?url",
        s,
    ):
        return False
    return True


# ---------------------------------------------------------------------------
# Template catalogue — names must match Interakt dashboard exactly
# ---------------------------------------------------------------------------

MIRACLE_BROCHURE = (
    "https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing"
)
MIRACLE_VIDEO = "https://youtu.be/-6t81PuwAYw"
MAP_URL = "https://maps.google.com/?q=Singapore+Marina+Indore"


@dataclass
class Scenario:
    name: str
    body_values: list[str]


@dataclass
class TemplateSpec:
    name: str
    param_count: int
    recipient: str  # lead | sales
    scenarios: list[Scenario]
    required: bool = True  # False = skip live failure if not yet on Interakt


def _scenarios() -> list[TemplateSpec]:
    long_snippet = (
        "We have premium options in Indore matching your interest in Singapore Marina — "
        "3 & 4 BHK with clubhouse, parking, and rooftop amenities. " * 8
    )[:1020]
    comparison_body = (
        "*Singapore Marina* — Vijay Nagar, 3 & 4 BHK from ₹85 Lakh. Rooftop pool, clubhouse.\n\n"
        "*Singapore Miracle* — Premium finishes, 2 & 3 BHK from ₹55 Lakh.\n\n"
        "*The Grand Virasat* — Modern design, 3 BHK from ₹72 Lakh."
    )

    return [
        TemplateSpec(
            "ssp_lead_intro_1",
            1,
            "lead",
            [
                Scenario("miracle_video", [MIRACLE_VIDEO]),
                Scenario("marina_video", ["https://youtu.be/vuPRnuMkPfw"]),
            ],
        ),
        TemplateSpec(
            "ssp_lead_intro_2",
            3,
            "lead",
            [
                Scenario(
                    "miracle_full",
                    [
                        "TestLead",
                        "Singapore Miracle premium project hai Sarthak Singapore Group ka.",
                        f"Yeh lo brochure — saari details isme hain: {MIRACLE_BROCHURE}",
                    ],
                ),
                Scenario(
                    "no_brochure_fallback",
                    [
                        "Priya",
                        "Luxuria ke baare mein details share karti hoon.",
                        "Main aapko pricing aur floor plans jaldi share karti hoon.",
                    ],
                ),
                Scenario(
                    "newline_sanitized",
                    [
                        "Amit\nKumar",
                        "Pitch line\twith\ttabs",
                        "Brochure line\nwith\nnewlines",
                    ],
                ),
            ],
        ),
        TemplateSpec(
            "ssp_followup_properties",
            2,
            "lead",
            [
                Scenario(
                    "marina",
                    ["Harshit", "We have premium options in Indore matching Singapore Marina."],
                ),
                Scenario("long_snippet", ["Priya", long_snippet]),
            ],
        ),
        TemplateSpec(
            "ssp_followup_urgent",
            3,
            "lead",
            [
                Scenario(
                    "miracle",
                    [
                        "Harshit",
                        "Singapore Miracle",
                        "Limited units available — several buyers booked visits this week.",
                    ],
                ),
                Scenario(
                    "unicode_name",
                    ["शिवानी", "Singapore Marina", "Launch pricing ends soon."],
                ),
            ],
        ),
        TemplateSpec(
            "ssp_followup_social",
            2,
            "lead",
            [
                Scenario(
                    "story",
                    [
                        "Rahul",
                        "A family recently booked at Singapore Marina and loved the amenities.",
                    ],
                ),
            ],
        ),
        TemplateSpec(
            "ssp_followup_comparison",
            2,
            "lead",
            [
                Scenario("comparison", ["Harshit", comparison_body]),
                Scenario("short", ["Priya", "Marina vs Miracle — reply YES for visit."]),
            ],
        ),
        TemplateSpec(
            "ssp_followup_breakup",
            3,
            "lead",
            [
                Scenario(
                    "soft",
                    ["Harshit", "Take your time — no rush at all.", "Singapore Marina"],
                ),
            ],
        ),
        TemplateSpec(
            "ssp_visit_reminder_24h",
            3,
            "lead",
            [
                Scenario(
                    "scheduled",
                    ["Harshit", "Singapore Marina", "Sat, 7 Jun, 11:00 AM IST"],
                ),
            ],
        ),
        TemplateSpec(
            "ssp_visit_reminder_2h",
            4,
            "lead",
            [
                Scenario(
                    "with_map",
                    [
                        "Harshit",
                        "Singapore Marina",
                        "11:00 AM today",
                        MAP_URL,
                    ],
                ),
            ],
        ),
        TemplateSpec(
            "ssp_visit_no_show",
            2,
            "lead",
            [
                Scenario("missed", ["Harshit", "Singapore Miracle"]),
            ],
        ),
        TemplateSpec(
            "ssp_visit_post",
            3,
            "lead",
            [
                Scenario(
                    "feedback",
                    [
                        "Harshit",
                        "Singapore Marina",
                        "How did you find the visit? Any questions we can help with?",
                    ],
                ),
            ],
        ),
        TemplateSpec(
            "ssp_sales_new_lead_9a",
            6,
            "sales",
            [
                Scenario(
                    "ctwa",
                    [
                        "Singapore Miracle",
                        "Rahul Sharma",
                        "+919876543210",
                        "L-999001",
                        "ctwa_whatsapp",
                        "Interested in Miracle, send me details #miracle",
                    ],
                ),
                Scenario(
                    "meta_form",
                    [
                        "Singapore Marina",
                        "Priya Sharma",
                        "+919988776655",
                        "L-999002",
                        "meta_lead_form",
                        "Meta Lead Form submission. Interested in Singapore Marina.",
                    ],
                ),
            ],
        ),
        TemplateSpec(
            "ssp_sales_lead_hot",
            6,
            "sales",
            [
                Scenario(
                    "hot",
                    [
                        "Riyasat Mahal",
                        "Rahul Sharma",
                        "+919876543210",
                        "75",
                        "L-999003",
                        "Sunday 4pm site visit confirm karna hai",
                    ],
                ),
            ],
            required=False,
        ),
        TemplateSpec(
            "ssp_sales_site_visit_booked",
            6,
            "sales",
            [
                Scenario(
                    "booked",
                    [
                        "Rahul Sharma",
                        "+919876543210",
                        "Singapore Marina",
                        "Sun, 29 Jun, 4:00 PM IST",
                        "72",
                        "L-999004",
                    ],
                ),
            ],
        ),
        TemplateSpec(
            "ssp_sales_lead_handoff",
            6,
            "sales",
            [
                Scenario(
                    "complaint_handoff",
                    [
                        "Singapore One Street",
                        "Yadav ji",
                        "+916268389911",
                        "L-606102",
                        "Complaint / handoff requested",
                        "Project mein boundary wall aur maintenance ka issue hai",
                    ],
                ),
                Scenario(
                    "callback_handoff",
                    [
                        "Singapore Marina",
                        "Rahul Sharma",
                        "+919876543210",
                        "L-999005",
                        "Callback requested",
                        "Please call me today",
                    ],
                ),
            ],
        ),
        TemplateSpec(
            "ssp_sales_location_request",
            7,
            "sales",
            [
                Scenario(
                    "location_ask",
                    [
                        "Rahul Sharma",
                        "919876543210",
                        "Singapore Marina",
                        "Where is the project location? Send map",
                        "Vijay Nagar, near Bombay Hospital, Indore",
                        MAP_URL,
                        "Your contact shown to lead: Harshit Divekar — +91 62654 47844",
                    ],
                ),
            ],
            required=False,  # create on Interakt before enabling location alerts
        ),
    ]


def load_env() -> dict[str, str]:
    env: dict[str, str] = dict(os.environ)
    p = REPO / ".env.local"
    if p.is_file():
        for line in p.read_text().splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                env.setdefault(k.strip(), v.strip().strip('"'))
    return env


def local_validate(spec: TemplateSpec, scenario: Scenario) -> list[str]:
    errors: list[str] = []
    vals = [tpl_sanitize(v) for v in scenario.body_values]
    if len(vals) != spec.param_count:
        errors.append(f"param count {len(vals)} != expected {spec.param_count}")
    for i, v in enumerate(vals):
        if not v:
            errors.append(f"param {i + 1} empty after sanitize")
        if re.search(r"[\t\r\n]", v):
            errors.append(f"param {i + 1} still has newline/tab after sanitize")
    if spec.name == "ssp_lead_intro_2" and len(vals) >= 3:
        block = vals[2]
        if "example.com" in block.lower():
            errors.append("brochure block contains example.com")
        if "brochure" in block.lower() and "http" in block.lower():
            url_m = re.search(r"https?://\S+", block)
            if url_m and not is_real_brochure_url(url_m.group(0)):
                errors.append(f"invalid brochure URL in block: {url_m.group(0)[:60]}")
    return errors


def interakt_send(
    auth: str,
    phone_local: str,
    tpl_name: str,
    body_values: list[str],
    lang: str = "en",
) -> tuple[bool, str]:
    payload = {
        "countryCode": "+91",
        "phoneNumber": phone_local,
        "type": "Template",
        "template": {
            "name": tpl_name,
            "languageCode": lang,
            "bodyValues": [tpl_sanitize(v) for v in body_values],
        },
    }
    req = urllib.request.Request(
        "https://api.interakt.ai/v1/public/message/",
        data=json.dumps(payload).encode(),
        method="POST",
        headers={"Content-Type": "application/json", "Authorization": auth},
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as r:
            body = r.read().decode()
            ok = r.status in (200, 201) and '"result":true' in body.replace(" ", "")
            return ok, f"{r.status} {body[:240]}"
    except urllib.error.HTTPError as e:
        return False, f"{e.code} {e.read().decode()[:320]}"


def resolve_test_phones(env: dict[str, str]) -> tuple[str, str]:
    """Return (lead_test_local, sales_test_local) — never real lead phones."""
    raw = env.get("INTERAKT_TEST_PHONE", "919999000001").strip()
    digits = re.sub(r"\D", "", raw)
    if digits.startswith("91") and len(digits) >= 12:
        lead_local = digits[2:12]
    elif len(digits) == 10:
        lead_local = digits
    else:
        lead_local = "9999000001"

    sales_raw = env.get("INTERAKT_TEST_SALES_PHONE", raw).strip()
    sales_digits = re.sub(r"\D", "", sales_raw)
    if sales_digits.startswith("91") and len(sales_digits) >= 12:
        sales_local = sales_digits[2:12]
    elif len(sales_digits) == 10:
        sales_local = sales_digits
    else:
        sales_local = lead_local

    # Block known real lead test numbers
    blocked = {"7000436274", "917000436274", "7470758083", "917470758083"}
    if lead_local in blocked or f"91{lead_local}" in blocked:
        lead_local = "9999000001"
    return lead_local, sales_local


def run_local_tests(specs: list[TemplateSpec]) -> tuple[int, int]:
    ok = fail = 0
    for spec in specs:
        for sc in spec.scenarios:
            errs = local_validate(spec, sc)
            label = f"{spec.name}/{sc.name}"
            if errs:
                fail += 1
                print(f"FAIL local {label}: {'; '.join(errs)}")
            else:
                ok += 1
                print(f"OK   local {label}")
    return ok, fail


def run_live_tests(
    env: dict[str, str],
    specs: list[TemplateSpec],
) -> tuple[int, int, list[str]]:
    key = env.get("INTERAKT_API_KEY", "").strip()
    if not key:
        print("SKIP live Interakt (no INTERAKT_API_KEY)")
        return 0, 0, []

    auth = f"Basic {key}"
    lead_phone, sales_phone = resolve_test_phones(env)
    print(f"Live test phones: lead={lead_phone} sales={sales_phone} (not real leads)")

    ok = fail = 0
    failures: list[str] = []
    for spec in specs:
        phone = sales_phone if spec.recipient == "sales" else lead_phone
        for sc in spec.scenarios:
            label = f"{spec.name}/{sc.name}"
            passed, msg = interakt_send(auth, phone, spec.name, sc.body_values)
            if passed:
                ok += 1
                print(f"OK   live {label}")
            else:
                if not spec.required:
                    print(f"WARN live {label} (optional — not on Interakt yet): {msg[:160]}")
                    continue
                fail += 1
                failures.append(f"{label}: {msg}")
                print(f"FAIL live {label}: {msg[:200]}")
    return ok, fail, failures


def verify_workflow_templates() -> None:
    import importlib.util

    def _load(name: str, path: Path):
        spec = importlib.util.spec_from_file_location(name, path)
        assert spec and spec.loader
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod

    deploy = _load("deploy", ROOT / "deploy-natural-vaani-reply.py")
    wf_path = Path("/tmp/wf-live.json")
    if not wf_path.is_file():
        print("SKIP workflow verify (no /tmp/wf-live.json)")
        return

    w = json.loads(wf_path.read_text(encoding="utf-8"))
    deploy.patch_normalize_lead_data_context(w)
    templates = _load("tpl", ROOT / "patch_whatsapp_templates.py")
    templates.patch_whatsapp_templates(w)
    visit_map = _load("visit_map", ROOT / "patch_visit_map_send.py")
    w = visit_map.patch_visit_map_send(w)
    notify_graph = _load("notify_graph", ROOT / "patch_notify_graph_http.py")
    w = notify_graph.patch_notify_http_nodes(w)

    expected_nodes = {
        "Send WhatsApp - Properties": "ssp_followup_properties",
        "Send WhatsApp - Urgent": "ssp_followup_urgent",
        "Send WhatsApp - Social Proof": "ssp_followup_social",
        "Send WhatsApp - Email Nudge": "ssp_followup_comparison",
        "Send WhatsApp - Breakup": "ssp_followup_breakup",
        "Send WhatsApp - 24hr Reminder": "ssp_visit_reminder_24h",
        "Send WhatsApp - 2hr Reminder": "ssp_visit_reminder_2h",
        "Send WhatsApp - No Show": "ssp_visit_no_show",
        "Send WhatsApp - Post Visit": "ssp_visit_post",
        "Send WhatsApp to Lead": "ssp_lead_intro_2",
    }
    for node_name, tpl in expected_nodes.items():
        node = next((n for n in w["nodes"] if n.get("name") == node_name), None)
        assert node, f"missing node {node_name}"
        body = str(node.get("parameters", {}).get("jsonBody", ""))
        assert tpl in body, f"{node_name} missing template {tpl}"
        # Broken line-wrap once emitted `+ + '...'` → unary plus → NaN in template params.
        assert "+ + '" not in body, f"{node_name} has double-unary-plus NaN bug in defaults"

    props = next(n for n in w["nodes"] if n.get("name") == "Send WhatsApp - Properties")
    props_body = str(props.get("parameters", {}).get("jsonBody", ""))
    assert "IndoreNaN" not in props_body
    assert "matching your interest" in props_body

    intro = next((n for n in w["nodes"] if n.get("name") == "Send Intro Video Link"), None)
    if intro:
        assert "ssp_lead_intro_1" in str(intro.get("parameters", {}).get("jsonBody", ""))

    notify = next(
        (n for n in w["nodes"] if n.get("name") == "Notify Salesperson via WhatsApp"),
        None,
    )
    assert notify and "ssp_sales_new_lead_9a" in str(notify.get("parameters", {}).get("jsonBody", ""))

    visit_notify = next(
        (n for n in w["nodes"] if n.get("name") == "Notify Salesperson - Visit Booked"),
        None,
    )
    assert visit_notify and "ssp_sales_site_visit_booked" in str(
        visit_notify.get("parameters", {}).get("jsonBody", "")
    )
    assert "+91' + t.slice(2)" in str(visit_notify.get("parameters", {}).get("jsonBody", ""))

    handoff = next(
        (n for n in w["nodes"] if n.get("name") == "Notify Salesperson - Connect Owner"),
        None,
    )
    assert handoff and "ssp_sales_lead_handoff" in str(handoff.get("parameters", {}).get("jsonBody", ""))

    print("OK   workflow template wiring verified")


def main() -> int:
    specs = _scenarios()
    print(f"=== SSP Vaani template suite ({len(specs)} templates) ===\n")

    loc_ok, loc_fail = run_local_tests(specs)
    print()

    env = load_env()
    live_ok = live_fail = 0
    live_failures: list[str] = []
    if env.get("INTERAKT_LIVE_TEMPLATE_TEST", "").strip() in ("1", "true", "yes"):
        live_ok, live_fail, live_failures = run_live_tests(env, specs)
        print()

    try:
        verify_workflow_templates()
    except Exception as e:
        print(f"FAIL workflow: {e}")
        return 1

    total_fail = loc_fail + live_fail
    print(
        f"\nSummary: local {loc_ok} ok / {loc_fail} fail"
        + (f"; live {live_ok} ok / {live_fail} fail" if live_ok or live_fail else "")
    )
    if live_failures:
        print("\nLive failures to fix:")
        for f in live_failures:
            print(f"  - {f}")
    return 1 if total_fail else 0


if __name__ == "__main__":
    sys.exit(main())
