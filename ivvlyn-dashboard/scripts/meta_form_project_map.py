#!/usr/bin/env python3
"""Load shared Meta form → project JS for n8n Code node injection."""

from __future__ import annotations

from pathlib import Path

_JS_PATH = Path(__file__).resolve().parent / "meta_form_project_map.js"


def meta_form_project_js() -> str:
    return _JS_PATH.read_text(encoding="utf-8")


# form_id → project slug (for tests + migration seeding)
META_FORM_ID_TO_SLUG: dict[str, str] = {
    "1690312332388156": "singapore-miracle",
    "1009602485346155": "singapore-one-street",
    "1636882207608779": "singapore-one-street",
    "1681127203135483": "the-grand-virasat",
    "26991139973912878": "the-grand-virasat",
    "1621185668972803": "oracle-city",
}

META_FORM_ID_TO_DISPLAY: dict[str, str] = {
    "1690312332388156": "Singapore Miracle",
    "1009602485346155": "Singapore One Street",
    "1636882207608779": "Singapore One Street",
    "1681127203135483": "The Grand Virasat",
    "26991139973912878": "The Grand Virasat",
    "1621185668972803": "Singapore Oracle City",
    "2444429542702159": "King Estate Maharaja",
    "1545979390490154": "Sarthak Singapore Group",
}
