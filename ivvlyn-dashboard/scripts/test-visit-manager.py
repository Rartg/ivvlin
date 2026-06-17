#!/usr/bin/env python3
"""Unit tests for Site Visit Manager timing (no real leads / no network)."""

from __future__ import annotations

import importlib.util
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def calc_action(
    lead: dict,
    *,
    now: datetime,
) -> str:
    stage = str(lead.get("stage") or "").lower()
    visit_at_raw = lead.get("visit_scheduled_at") or lead.get("next_follow_up")
    if not visit_at_raw:
        return "none"
    if lead.get("dnd") or lead.get("mode") == "human":
        return "none"

    visit_ms = datetime.fromisoformat(str(visit_at_raw).replace("Z", "+00:00")).timestamp()
    now_ms = now.timestamp()
    hours_diff = (visit_ms - now_ms) / 3600
    hours_until = hours_diff if hours_diff > 0 else 0
    hours_since = abs(hours_diff) if hours_diff < 0 else 0

    if stage == "site_visit_booked":
        if not lead.get("reminder_24hr_sent") and hours_until > 0 and hours_until <= 30:
            return "reminder_24hr"
        if not lead.get("reminder_2hr_sent") and hours_until > 0 and hours_until <= 3.5:
            return "reminder_2hr"
        if not lead.get("no_show_message_sent") and hours_since >= 1 and hours_since <= 8:
            return "no_show"
    elif stage == "site_visit_completed":
        completed_raw = lead.get("visit_completed_at") or visit_at_raw
        done_ms = datetime.fromisoformat(str(completed_raw).replace("Z", "+00:00")).timestamp()
        hours_since_complete = (now_ms - done_ms) / 3600
        if not lead.get("post_visit_sent") and 20 <= hours_since_complete <= 72:
            return "post_visit_followup"
    return "none"


def test_24hr_window() -> None:
    now = datetime(2026, 6, 16, 4, 0, tzinfo=timezone.utc)
    visit = (now + timedelta(hours=24)).isoformat()
    assert calc_action(
        {
            "stage": "site_visit_booked",
            "visit_scheduled_at": visit,
            "reminder_24hr_sent": False,
            "reminder_2hr_sent": False,
            "no_show_message_sent": False,
        },
        now=now,
    ) == "reminder_24hr"


def test_2hr_window() -> None:
    now = datetime(2026, 6, 17, 2, 0, tzinfo=timezone.utc)
    visit = (now + timedelta(hours=2)).isoformat()
    lead = {
        "stage": "site_visit_booked",
        "visit_scheduled_at": visit,
        "reminder_24hr_sent": True,
        "reminder_2hr_sent": False,
        "no_show_message_sent": False,
    }
    assert calc_action(lead, now=now) == "reminder_2hr"


def test_wrong_next_follow_up_ignored_when_visit_scheduled_at_set() -> None:
    """Regression: lead.next_follow_up was wrong but site_visits.scheduled_at is source of truth."""
    now = datetime(2026, 6, 16, 4, 0, tzinfo=timezone.utc)
    wrong_lead_time = "2026-06-15T10:00:00+00:00"
    correct_visit = "2026-06-17T04:30:00+00:00"
    assert calc_action(
        {
            "stage": "site_visit_booked",
            "next_follow_up": wrong_lead_time,
            "visit_scheduled_at": correct_visit,
            "reminder_24hr_sent": False,
            "reminder_2hr_sent": False,
            "no_show_message_sent": False,
        },
        now=now,
    ) == "reminder_24hr"


def test_no_show_after_missed_visit() -> None:
    now = datetime(2026, 6, 17, 8, 0, tzinfo=timezone.utc)
    visit = "2026-06-17T04:30:00+00:00"
    assert calc_action(
        {
            "stage": "site_visit_booked",
            "visit_scheduled_at": visit,
            "reminder_24hr_sent": True,
            "reminder_2hr_sent": True,
            "no_show_message_sent": False,
        },
        now=now,
    ) == "no_show"


def test_dedup_flags() -> None:
    now = datetime(2026, 6, 16, 4, 0, tzinfo=timezone.utc)
    visit = (now + timedelta(hours=24)).isoformat()
    assert (
        calc_action(
            {
                "stage": "site_visit_booked",
                "visit_scheduled_at": visit,
                "reminder_24hr_sent": True,
                "reminder_2hr_sent": False,
                "no_show_message_sent": False,
            },
            now=now,
        )
        == "none"
    )


def test_workflow_patch_present() -> None:
    spec = importlib.util.spec_from_file_location("pvm", ROOT / "patch_visit_manager.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert mod.ENRICH_NODE == "Enrich Visit From Site Visits"
    assert "reminder_24hr_sent" in mod.CALC_JS


def main() -> int:
    test_24hr_window()
    test_2hr_window()
    test_wrong_next_follow_up_ignored_when_visit_scheduled_at_set()
    test_no_show_after_missed_visit()
    test_dedup_flags()
    test_workflow_patch_present()
    print("OK visit-manager tests (6 scenarios)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
