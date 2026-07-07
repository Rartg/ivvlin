#!/usr/bin/env python3
"""
Verify each SSP CTWA project resolves to the correct brochure + video URLs.

Usage:
  python3 scripts/test-project-assets.py              # matcher unit tests only
  python3 scripts/test-project-assets.py --live     # + fire n8n interakt webhooks
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent

# CTWA prefills (same as engagement gate)
PROJECT_TESTS = [
    {
        "label": "Miracle",
        "slug": "singapore-miracle",
        "prefill": "Interested in Miracle, send me details #miracle",
        "brochure_id": "194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh",
        "video_id": "-6t81PuwAYw",
        "test_phone": "91999002001",
    },
    {
        "label": "Marina",
        "slug": "singapore-marina",
        "prefill": "Interested in Marina, send me details #marina",
        "brochure_id": "1ktab6kgQSJqD2nFhlKThlQB6p-j7m5YN",
        "video_id": "vuPRnuMkPfw",
        "test_phone": "91999002002",
    },
    {
        "label": "One Street",
        "slug": "singapore-one-street",
        "prefill": "Interested in One Street, send me details #onestreet",
        "brochure_id": "1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW",
        "video_id": "NKRHTXwnvC0",
        "test_phone": "91999002003",
    },
    {
        "label": "Grand Virasat",
        "slug": "the-grand-virasat",
        "prefill": "Interested in The Grand Virasat, send me details #grandvirasat",
        "brochure_id": "121pY5WL62w4yphKQXbSDdYYi6Aib1m-U",
        "video_id": "SlyFH5_Ywa8",
        "test_phone": "91999002004",
    },
    {
        "label": "Oracle city",
        "slug": "oracle-city",
        "prefill": "Interested in Oracle city, send me details #Oracle city",
        "brochure_id": "1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM",
        "video_id": "HVzU7ZxuI4M",
        "test_phone": "91999002005",
    },
    {
        "label": "Luxuria",
        "slug": "luxuria",
        "prefill": "Interested in Luxuria, send me details #luxuria",
        "brochure_id": "",
        "video_id": "",
        "test_phone": "91999002006",
    },
    {
        "label": "Riyasat Mahal",
        "slug": "the-grand-riyasat",
        "prefill": "Interested in Riyasat Mahal, send me details #Riyasat Mahal",
        "brochure_id": "10V0nb7mi9mnvGTpxEMPl3rkB1d-NQzUI",
        "video_id": "NQK_E1APFAI",
        "test_phone": "91999002007",
    },
    {
        "label": "Maharaja",
        "slug": "king-estate-maharaja",
        "prefill": "Interested in Maharaja, send me details #Maharaja",
        "brochure_id": "1SRzOvboNKWzffp4hXt4gwPgC8s3nYqRJ",
        "video_id": "",
        "test_phone": "91999002008",
    },
]

WRONG_BROCHURE_IDS = {
t["brochure_id"] for t in PROJECT_TESTS if t["brochure_id"]
}
WRONG_VIDEO_IDS = {t["video_id"] for t in PROJECT_TESTS if t["video_id"]}


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def slug_from_ctwa(msg: str) -> str:
    m = (msg or "").lower()
    for hm in re.finditer(r"#([a-z0-9][a-z0-9 _-]*)", m, re.I):
        tag = re.sub(r"[^a-z0-9]", "", hm.group(1))
        tag_map = {
            "miracle": "singapore-miracle",
            "marina": "singapore-marina",
            "onestreet": "singapore-one-street",
            "grandvirasat": "the-grand-virasat",
            "virasat": "the-grand-virasat",
            "grandriyasat": "the-grand-riyasat",
            "riyasat": "the-grand-riyasat",
            "riyasatmahal": "the-grand-riyasat",
            "maharaja": "king-estate-maharaja",
            "kingestatemaharaja": "king-estate-maharaja",
            "oraclecity": "oracle-city",
            "luxuria": "luxuria",
        }
        if tag in tag_map:
            return tag_map[tag]
    cm = re.search(r"interested in\s+([^,#.\n]+)", m, re.I)
    if cm:
        phrase = _norm(cm.group(1))
        hints = [
            (re.compile(r"miracle", re.I), "singapore-miracle"),
            (re.compile(r"oracle\s*city|singapore\s*oracle", re.I), "oracle-city"),
            (re.compile(r"grand\s*virasat|virasat", re.I), "the-grand-virasat"),
            (re.compile(r"grand\s*riyasat|riyasat\s*mahal|\briyasat\b", re.I), "the-grand-riyasat"),
            (re.compile(r"king\s*estate|maharaja", re.I), "king-estate-maharaja"),
            (re.compile(r"one\s*street|onestreet", re.I), "singapore-one-street"),
            (re.compile(r"marina", re.I), "singapore-marina"),
            (re.compile(r"luxuria", re.I), "luxuria"),
        ]
        for rx, slug in hints:
            if rx.search(phrase):
                return slug
    return ""


def match_project(prefill: str, projects: list[dict]) -> dict | None:
    slug = slug_from_ctwa(prefill)
    if not slug:
        return None
    slug_norm = _norm(slug.replace("-", " "))
    for p in projects:
        name_norm = _norm(p.get("name", "").replace("-", " "))
        if name_norm == slug_norm or name_norm.replace(" ", "-") == slug:
            return p
    return None


def load_projects_from_supabase() -> list[dict]:
    url = os.environ.get("NEXT_PUBLIC_SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    client_id = os.environ.get("SSP_CLIENT_ID", "370d4053-be24-4368-8f8b-68d8d9da4b03")
    if not url or not key:
        return []
    req = urllib.request.Request(
        f"{url}/rest/v1/projects?client_id=eq.{client_id}&is_active=eq.true&select=name,display_name,brochure_url,video_url",
        headers={"apikey": key, "Authorization": f"Bearer {key}"},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode())


def run_matcher_tests(projects: list[dict]) -> list[dict]:
    results = []
    for t in PROJECT_TESTS:
        matched = match_project(t["prefill"], projects)
        brochure = (matched or {}).get("brochure_url") or ""
        video = (matched or {}).get("video_url") or ""
        ok_b = t["brochure_id"] in brochure
        ok_v = t["video_id"] in video
        wrong_b = [bid for bid in WRONG_BROCHURE_IDS if bid != t["brochure_id"] and bid in brochure]
        wrong_v = [vid for vid in WRONG_VIDEO_IDS if vid != t["video_id"] and vid in video]
        results.append(
            {
                **t,
                "matched_name": (matched or {}).get("name"),
                "brochure_url": brochure,
                "video_url": video,
                "ok": ok_b and ok_v and not wrong_b and not wrong_v,
                "ok_brochure": ok_b,
                "ok_video": ok_v,
            }
        )
    return results


def interakt_payload(phone: str, prefill: str, msg_id: str) -> dict:
    local = phone[-10:]
    return {
        "type": "message_received",
        "data": {
            "customer": {
                "id": f"test-{msg_id}",
                "channel_phone_number": local,
                "traits": {"name": f"Test {msg_id}", "phone": local},
            },
            "message": {
                "id": msg_id,
                "message": prefill,
                "meta_data": {"source_type": "ad"},
            },
        },
    }


def post_interakt_webhook(base_url: str, payload: dict) -> tuple[int, str]:
    url = f"{base_url.rstrip('/')}/webhook/interakt-inbound"
    data = json.dumps(payload).encode()
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, resp.read().decode()[:200]
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:200]


def fetch_live_messages(phone: str) -> list[str]:
    url = os.environ.get("NEXT_PUBLIC_SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not url or not key:
        return []
    digits = re.sub(r"\D", "", phone)
    variants = {digits, f"91{digits[-10:]}", f"911{digits[-10:]}"}
    lead_id = None
    for v in variants:
        lead_req = urllib.request.Request(
            f"{url}/rest/v1/leads?phone=eq.{v}&select=id&limit=1",
            headers={"apikey": key, "Authorization": f"Bearer {key}"},
        )
        try:
            with urllib.request.urlopen(lead_req, timeout=20) as resp:
                rows = json.loads(resp.read().decode())
            if rows:
                lead_id = rows[0]["id"]
                break
        except urllib.error.HTTPError:
            continue
    if not lead_id:
        return []
    msg_req = urllib.request.Request(
        f"{url}/rest/v1/messages?lead_id=eq.{lead_id}&direction=eq.outbound&select=message_body&order=created_at.asc",
        headers={"apikey": key, "Authorization": f"Bearer {key}"},
    )
    with urllib.request.urlopen(msg_req, timeout=20) as resp:
        msgs = json.loads(resp.read().decode())
    return [m.get("message_body") or "" for m in msgs]


def verify_live_outbound(bodies: list[str], t: dict) -> dict:
    joined = "\n".join(bodies)
    has_brochure = t["brochure_id"] in joined
    has_video = t["video_id"] in joined
    wrong_b = [bid for bid in WRONG_BROCHURE_IDS if bid != t["brochure_id"] and bid in joined]
    wrong_v = [vid for vid in WRONG_VIDEO_IDS if vid != t["video_id"] and vid in joined]
    return {
        "has_brochure": has_brochure,
        "has_video": has_video,
        "wrong_brochure": wrong_b,
        "wrong_video": wrong_v,
        "ok": has_brochure and has_video and not wrong_b and not wrong_v,
        "bodies": bodies,
    }


def load_env_local() -> None:
    env_path = ROOT.parent / ".env.local"
    if not env_path.is_file():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"'))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true", help="Fire live n8n interakt webhooks")
    args = parser.parse_args()
    load_env_local()

    projects = load_projects_from_supabase()
    if not projects:
        print("WARN: could not load projects from Supabase — using matcher slug tests only")

    print("=== Matcher + Supabase asset tests ===")
    matcher_results = run_matcher_tests(projects)
    all_ok = True
    for r in matcher_results:
        status = "PASS" if r["ok"] else "FAIL"
        all_ok = all_ok and r["ok"]
        print(f"{status}  {r['label']:14} slug={r['matched_name']}")
        print(f"       brochure: {'OK' if r['ok_brochure'] else 'MISSING'}  {r['brochure_url'][:70]}...")
        print(f"       video:    {'OK' if r['ok_video'] else 'MISSING'}  {r['video_url'][:70]}...")

    if not args.live:
        return 0 if all_ok else 1

    base = os.environ.get("N8N_BASE_URL", "https://n8n.ivvlin.com")
    print("\n=== Live n8n CTWA webhook tests ===")
    live_ok = True
    for t in PROJECT_TESTS:
        payload = interakt_payload(t["test_phone"], t["prefill"], f"asset-test-{t['slug']}")
        code, body = post_interakt_webhook(base, payload)
        print(f"POST {t['label']:14} → HTTP {code}")
        time.sleep(22)
        outbound = fetch_live_messages(t["test_phone"])
        live = verify_live_outbound(outbound, t)
        status = "PASS" if live["ok"] else "FAIL"
        live_ok = live_ok and live["ok"]
        print(f"  {status} brochure={live['has_brochure']} video={live['has_video']}")
        if live["wrong_brochure"]:
            print(f"       WRONG brochure ids: {live['wrong_brochure']}")
        if live["wrong_video"]:
            print(f"       WRONG video ids: {live['wrong_video']}")
        if not live["ok"] and outbound:
            for i, b in enumerate(outbound):
                print(f"       msg[{i}]: {b[:120].replace(chr(10), ' ')}")

    return 0 if all_ok and live_ok else 1


if __name__ == "__main__":
    sys.exit(main())
