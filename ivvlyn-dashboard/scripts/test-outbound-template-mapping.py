#!/usr/bin/env python3
"""Assert outbound Meta template variable mapping matches approved SSP templates."""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent


def main() -> int:
    wa = (ROOT / "patch_whatsapp_templates.py").read_text(encoding="utf-8")
    intro = (ROOT / "patch_intro_video_interakt.py").read_text(encoding="utf-8")
    notify = (ROOT / "patch_new_lead_salesperson_notify.py").read_text(encoding="utf-8")

    assert "ivvResolveBrochure" in wa
    assert "ivvIsRealBrochureUrl" in wa
    assert "ivvTplLang" in wa
    assert (
        "var leadFormDefaults = isBroker "
        in wa
    )
    assert "ivvWelcomeBrochureTemplate(bm)];" in wa
    assert "var useSession = !isLeadForm && (isInbound || ivvSessionOpen(nl) || !!claudeRaw)" in wa
    assert "forceTpl = isLeadForm && !isInbound" in intro
    assert "bodyValues: [tplSanitize(link)]" in intro
    assert "INTRO_SESSION_BODY_SUFFIX" in intro
    assert "INTRO_SESSION_BODY_PREFIX" in intro
    assert "+ link + '" in intro and "INTRO_SESSION_BODY_SUFFIX" in intro
    assert "🎥 ' + link" not in intro
    assert "String(lead.message || lead.message_body || '').substring(0, 220)" in notify
    assert "String(lead.lead_id || bm.lead_id || '')" in notify

    print("OK outbound template mapping")
    assert "ssp_lead_intro_1" in intro
    assert "ssp_lead_intro_2" in wa
    print("  ssp_lead_intro_1: {{1}} = project video URL (template); CTWA stays session text")
    print("  ssp_lead_intro_2: {{1}} name, {{2}} pitch, {{3}} brochure only; question is static in Meta template")
    print("  ssp_sales_new_lead_9a: {{6}} = lead.message (e.g. CTWA prefill)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
