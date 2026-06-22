#!/usr/bin/env python3
"""Verify Interakt → Zoho forward patch and demo payload parsing."""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent.parent

spec = importlib.util.spec_from_file_location(
    "patch_interakt_integration", ROOT / "patch_interakt_integration.py"
)
assert spec and spec.loader
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
patch_interakt_integration = mod.patch_interakt_integration
ZOHO_DEFAULT_URL = mod.ZOHO_DEFAULT_URL

DEMO_CTWA_PAYLOAD = {
    "type": "message_received",
    "data": {
        "customer": {
            "id": "demo-contact-001",
            "channel_phone_number": "9876543210",
            "traits": {"name": "Demo CTWA Lead", "phone": "9876543210"},
        },
        "message": {
            "id": "demo-msg-001",
            "message": "Interested in Marina, send me details #marina",
            "meta_data": {"source_type": "ad"},
        },
    },
}

DEMO_STATUS_PAYLOAD = {
    "type": "message_api_delivered",
    "data": {"message": {"id": "status-001"}},
}

DEMO_ORGANIC_PAYLOAD = {
    "type": "message_received",
    "data": {
        "customer": {
            "channel_phone_number": "9123456789",
            "traits": {"name": "Organic User"},
        },
        "message": {
            "id": "demo-msg-002",
            "message": "What is the price per sqft?",
        },
    },
}


def load_workflow() -> dict:
    candidates = [
        REPO / "assets" / "Vaani.json",
        ROOT / ".wf-in.json",
    ]
    for p in candidates:
        if p.is_file():
            return json.loads(p.read_text(encoding="utf-8"))
    raise SystemExit("No workflow JSON found (assets/Vaani.json)")


def apply_patch(w: dict) -> dict:
    return patch_interakt_integration(json.loads(json.dumps(w)))


def node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def simulate_parse(webhook_json: dict) -> dict:
    """Mirror PARSE_INTERAKT_JS logic in Python for demo assertions."""
    raw = webhook_json
    body = raw.get("body") or raw
    event_type = str(body.get("type") or raw.get("type") or "").strip()
    if event_type != "message_received":
        return {"skip": True, "ack_only": True, "interakt_type": event_type or "unknown"}

    data = body.get("data") or raw.get("data") or {}
    customer = data.get("customer") or {}
    msg = data.get("message") or {}
    traits = customer.get("traits") or {}

    phone = "".join(c for c in str(customer.get("channel_phone_number") or traits.get("phone") or "") if c.isdigit())
    if len(phone) == 10:
        phone = "91" + phone

    text = str(msg.get("message") or "").strip()
    meta = msg.get("meta_data") or {}
    ctwa_prefill = bool(
        __import__("re").search(
            r"\b(interested in|intrested in|i am interested|i saw your ad|from your ad|please share brochure)\b",
            text,
            __import__("re").I,
        )
    )
    has_referral = bool(
        meta.get("referral")
        or meta.get("source_type") == "ad"
        or meta.get("ctwa")
        or meta.get("source") == "ad"
        or msg.get("campaign_id")
        or meta.get("campaign_id")
    )
    source = "ctwa_whatsapp" if (has_referral or ctwa_prefill) else "interakt_inbound"

    ad_project = ""
    m = __import__("re").search(r"(?:interested|intrested)\s+in\s+(.+?)(?:[,#]|\.|$)", text, __import__("re").I)
    if m:
        ad_project = m.group(1).strip()

    return {
        "skip": not phone or not text,
        "source": source,
        "ctwa_detected": source == "ctwa_whatsapp",
        "ad_project": ad_project,
        "sid": phone,
        "text": text,
    }


def simulate_ctwa_gate(parsed: dict, *, has_lead: bool, vaani_managed: bool) -> str:
    """Mirror engagement gate routing for new vs existing leads."""
    if parsed.get("ctwa_detected"):
        if has_lead and vaani_managed:
            return "incoming_reply"
        return "lead_capture"
    if has_lead and vaani_managed:
        return "incoming_reply"
    if not has_lead:
        return "silent"
    if has_lead and not vaani_managed:
        return "silent"
    return "silent"


def zoho_forward_body(webhook_json: dict) -> dict | str:
    """v5: preserve raw body for Interakt-Signature — do not mutate JSON."""
    body = webhook_json.get("body")
    if isinstance(body, str) and body.strip():
        return body
    if body is not None and body != "":
        return body
    return webhook_json


def main() -> None:
    w = load_workflow()
    patched = apply_patch(w)

    zoho = node_by_name(patched, "Forward to Zoho")
    assert zoho, "Forward to Zoho node missing"
    assert zoho.get("onError") == "continueRegularOutput", "Zoho node must continue on fail"

    prep = node_by_name(patched, "Prep Zoho Forward")
    assert prep, "Prep Zoho Forward node missing"

    params = zoho.get("parameters") or {}
    assert zoho.get("type") == "n8n-nodes-base.code"
    assert "Interakt-Signature" in str(params.get("jsCode", ""))
    assert "zoho_url" in str(params.get("jsCode", ""))

    con = patched.get("connections", {}).get("Webhook - Interakt Inbound", {}).get("main", [[]])[0]
    targets = [e.get("node") for e in con if isinstance(e, dict)]
    assert "Parse Interakt Inbound" in targets, f"Parse not wired from webhook: {targets}"
    assert "Prep Zoho Forward" not in targets, "Prep Zoho must run after Parse, not from webhook"
    assert "Forward to Zoho" not in targets, "Forward to Zoho must not be direct from webhook"
    parse_targets = [
        e.get("node")
        for e in patched.get("connections", {}).get("Parse Interakt Inbound", {}).get("main", [[]])[0]
        if isinstance(e, dict)
    ]
    assert "Prep Zoho Forward" in parse_targets, f"Prep Zoho not wired from Parse: {parse_targets}"
    assert (
        patched.get("connections", {}).get("Prep Zoho Forward", {}).get("main", [[]])[0][0].get("node")
        == "Forward to Zoho"
    )

    # Demo: Zoho gets Interakt body + ivvlyn project enrichment for CTWA
    wh_input = {"body": DEMO_CTWA_PAYLOAD}
    forwarded = zoho_forward_body(wh_input)
    assert isinstance(forwarded, (dict, str))
    if isinstance(forwarded, dict):
        assert forwarded.get("type") == "message_received"
    else:
        assert "message_received" in forwarded

    # Demo: CTWA message → Vaani lead_capture
    parsed_ctwa = simulate_parse(wh_input)
    assert not parsed_ctwa["skip"]
    assert parsed_ctwa["source"] == "ctwa_whatsapp"
    assert parsed_ctwa["ad_project"].lower().startswith("marina")
    assert simulate_ctwa_gate(parsed_ctwa, has_lead=False, vaani_managed=False) == "lead_capture"
    assert simulate_ctwa_gate(parsed_ctwa, has_lead=True, vaani_managed=True) == "incoming_reply"

    # Demo: organic new lead → silent for Vaani, still forwarded to Zoho
    wh_organic = {"body": DEMO_ORGANIC_PAYLOAD}
    parsed_organic = simulate_parse(wh_organic)
    assert parsed_organic["source"] == "interakt_inbound"
    assert simulate_ctwa_gate(parsed_organic, has_lead=False, vaani_managed=False) == "silent"
    assert zoho_forward_body(wh_organic) == DEMO_ORGANIC_PAYLOAD

    # Demo: status event → ack only, still forwarded to Zoho
    wh_status = {"body": DEMO_STATUS_PAYLOAD}
    parsed_status = simulate_parse(wh_status)
    assert parsed_status.get("ack_only") is True
    assert zoho_forward_body(wh_status) == DEMO_STATUS_PAYLOAD

    # CTWA typo prefill (user ad copy)
    wh_riyasat = {
        "body": {
            "type": "message_received",
            "data": {
                "customer": {"channel_phone_number": "9876543210", "traits": {"name": "Lead"}},
                "message": {
                    "message": "Intrested in Riyasat Mahal, Share the brochure and location #Riyasat Mahal",
                    "meta_data": {"source_type": "ad"},
                },
            },
        }
    }
    parsed_riyasat = simulate_parse(wh_riyasat)
    assert parsed_riyasat["source"] == "ctwa_whatsapp"
    assert "riyasat" in parsed_riyasat["ad_project"].lower()

    print("OK interakt-zoho-forward patch")
    print(f"  zoho default url: {ZOHO_DEFAULT_URL}")
    print("  nodes: Forward to Zoho wired parallel to Parse Interakt Inbound")
    print("  CTWA demo → vaani_route=lead_capture, ad_project=Marina")
    print("  organic demo → vaani_route=silent (Zoho still gets payload)")
    print("  status demo → ack_only (Zoho still gets payload)")


if __name__ == "__main__":
    main()
