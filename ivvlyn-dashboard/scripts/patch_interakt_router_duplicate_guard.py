#!/usr/bin/env python3
"""Stop duplicate Interakt message ids before routing existing leads to Vaani replies."""

from __future__ import annotations

import json
import sys
from copy import deepcopy
from pathlib import Path


MARKER = "[ivvlyn] interakt router duplicate guard v1"


DUPLICATE_GUARD_JS = f"""
// {MARKER}
const providerMessageId = String(
  ev.extra?.wamid ||
  ev.extra?.interakt_message_id ||
  ev.message_id ||
  ev.whatsapp_message_id ||
  ''
).trim();
let duplicateInbound = false;
let duplicateReason = '';

const enc = (v) => encodeURIComponent(String(v ?? ''));
const trimSlash = (u) => String(u || '').replace(/\\/$/, '');

async function hasOlderLoggedProviderMessage(leadUuid, providerId) {{
  const supabaseUrl = trimSlash($env.SUPABASE_URL || '');
  const key = String($env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !key || !leadUuid || !providerId) return false;
  const cutoff = new Date(Date.now() - 8000).toISOString();
  try {{
    const rows = await this.helpers.httpRequest({{
      method: 'GET',
      url: `${{supabaseUrl}}/rest/v1/messages?lead_id=eq.${{enc(leadUuid)}}&provider_message_id=eq.${{enc(providerId)}}&created_at=lt.${{enc(cutoff)}}&select=id&limit=1`,
      headers: {{ apikey: key, Authorization: `Bearer ${{key}}`, Accept: 'application/json' }},
      json: true,
      timeout: 8000,
    }});
    return Array.isArray(rows) && rows.length > 0;
  }} catch (e) {{
    return false;
  }}
}}

async function claimRouterInbound(providerId) {{
  const supabaseUrl = trimSlash($env.SUPABASE_URL || '');
  const key = String($env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !key || !providerId) return {{ claimed: true, reason: 'missing_key' }};
  try {{
    await this.helpers.httpRequest({{
      method: 'POST',
      url: `${{supabaseUrl}}/rest/v1/webhook_idempotency`,
      headers: {{
        apikey: key,
        Authorization: `Bearer ${{key}}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      }},
      body: {{
        provider: 'vaani',
        event_id: `router:reply:${{providerId}}`,
        payload: {{ path: 'interakt-router', sid: ev.sid || '', source: ev.source || '' }},
        processed_at: new Date().toISOString(),
      }},
    }});
    return {{ claimed: true, reason: 'claimed' }};
  }} catch (e) {{
    const sc = Number(e.statusCode || e.httpCode || e.status || 0);
    const msg = String(e?.message || e);
    if (sc === 409 || /409|23505|duplicate key|already exists/i.test(msg)) {{
      return {{ claimed: false, reason: 'duplicate' }};
    }}
    return {{ claimed: true, reason: 'claim_error' }};
  }}
}}

if (hasLead && providerMessageId) {{
  if (await hasOlderLoggedProviderMessage.call(this, lead.id, providerMessageId)) {{
    duplicateInbound = true;
    duplicateReason = 'duplicate_provider_message_logged';
  }} else {{
    const routerClaim = await claimRouterInbound.call(this, providerMessageId);
    if (!routerClaim.claimed && routerClaim.reason === 'duplicate') {{
      duplicateInbound = true;
      duplicateReason = 'duplicate_provider_message_claim';
    }}
  }}
}}
"""


def _node_by_name(workflow: dict, name: str) -> dict:
    matches = [n for n in workflow.get("nodes", []) if n.get("name") == name]
    if not matches:
        raise SystemExit(f"missing node: {name}")
    if len(matches) > 1:
        raise SystemExit(f"duplicate node name: {name}")
    return matches[0]


def patch_interakt_router_duplicate_guard(workflow: dict) -> dict:
    patched = deepcopy(workflow)
    node = _node_by_name(patched, "Vaani Engagement Router")
    params = node.setdefault("parameters", {})
    code = params.get("jsCode")
    if not isinstance(code, str):
        raise SystemExit("Vaani Engagement Router: missing jsCode")

    if MARKER not in code:
        needle = "let vaani_route = 'silent';\nlet vaani_gate_reason = 'not_vaani_cohort';\n"
        if needle not in code:
            raise SystemExit("Vaani Engagement Router: route marker not found")
        code = code.replace(needle, needle + DUPLICATE_GUARD_JS, 1)

    route_needle = "} else if (hasLead && !vaaniManaged) {\n  vaani_route = 'silent';\n  vaani_gate_reason = 'legacy_lead_in_db';\n}\n\nreturn [{"
    route_patch = "} else if (hasLead && !vaaniManaged) {\n  vaani_route = 'silent';\n  vaani_gate_reason = 'legacy_lead_in_db';\n}\n\nif (duplicateInbound && vaani_route === 'incoming_reply') {\n  vaani_route = 'silent';\n  vaani_gate_reason = duplicateReason || 'duplicate_provider_message';\n}\n\nreturn [{"
    if "duplicateInbound && vaani_route === 'incoming_reply'" not in code:
        if route_needle not in code:
            raise SystemExit("Vaani Engagement Router: return marker not found")
        code = code.replace(route_needle, route_patch, 1)

    params["jsCode"] = code
    return patched


def main() -> None:
    if len(sys.argv) not in (2, 3):
        raise SystemExit("usage: patch_interakt_router_duplicate_guard.py <input.json> [output.json]")
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2]) if len(sys.argv) == 3 else None
    workflow = json.loads(src.read_text(encoding="utf-8"))
    patched = patch_interakt_router_duplicate_guard(workflow)
    payload = json.dumps(patched, indent=2)
    if dst:
        dst.write_text(payload + "\n", encoding="utf-8")
    else:
        sys.stdout.write(payload)


if __name__ == "__main__":
    main()
