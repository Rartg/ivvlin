#!/usr/bin/env python3
"""Resolve Interakt webhook HMAC secret (password from Basic auth API key)."""

from __future__ import annotations

import base64
import os


def looks_like_interakt_api_key(secret: str) -> bool:
    s = str(secret or "").strip()
    if not s:
        return False
    if s.startswith("bi1Q") or s.lower().startswith("basic "):
        return True
    try:
        decoded = base64.b64decode(s.replace("Basic ", "", 1)).decode()
        return ":" in decoded and len(decoded) > 10
    except Exception:
        return False


def extract_secret_from_interakt_api_key(api_key: str) -> str:
    """Interakt Secret Key is base64; decoded value ends with ':' — strip it for HMAC."""
    s = str(api_key or "").strip()
    if not s:
        return ""
    try:
        b64 = s.replace("Basic ", "", 1).strip()
        decoded = base64.b64decode(b64).decode()
        if decoded.endswith(":"):
            secret = decoded[:-1]
            return secret if secret else ""
        if ":" in decoded:
            password = decoded.split(":", 1)[1]
            if password:
                return password
            prefix = decoded.split(":", 1)[0]
            return prefix if prefix else ""
        if len(decoded) >= 8:
            return decoded
    except Exception:
        return ""
    return ""


def resolve_interakt_signing_secret(explicit: str | None = None) -> str:
    """Return plain-text webhook HMAC secret (not the base64 Interakt API key)."""
    direct = str(explicit or "").strip()
    if direct and not looks_like_interakt_api_key(direct):
        return direct
    if direct and looks_like_interakt_api_key(direct):
        extracted = extract_secret_from_interakt_api_key(direct)
        if extracted:
            return extracted
    for key in (
        os.environ.get("INTERAKT_WEBHOOK_SECRET", ""),
        os.environ.get("ZOHO_BOTHOOKS_SIGNING_SECRET", ""),
    ):
        val = str(key or "").strip()
        if not val:
            continue
        if not looks_like_interakt_api_key(val):
            return val
        extracted = extract_secret_from_interakt_api_key(val)
        if extracted:
            return extracted
    api = str(os.environ.get("INTERAKT_API_KEY", "")).strip()
    if api and looks_like_interakt_api_key(api):
        extracted = extract_secret_from_interakt_api_key(api)
        if extracted:
            return extracted
    return ""
