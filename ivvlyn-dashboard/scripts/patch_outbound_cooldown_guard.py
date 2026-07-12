#!/usr/bin/env python3
"""
Inbound reply outbound path: one send per inbound wamid, never block on DND when customer re-engages.

- Outbound Cooldown Guard: skip DND check when a fresh inbound event id exists
- Burst coalesce: max one outbound per lead per 2 minutes
- Soft ack skip: Ok / Thanks / main dekh leta hu → no reply
- Wire Update Lead → Outbound Cooldown Guard → Send (anti-spam idempotency)
- Rule-Based Scoring Engine: clear auto-DND on real customer inbound (not spam/remove),
  and keep CTWA/form first-touch echoes cold until the customer actually replies.
"""

from __future__ import annotations

import json
import re
import uuid
from pathlib import Path

MARKER = "[ivvlyn] outbound cooldown v7"

OUTBOUND_COOLDOWN_JS = f"""// {MARKER}
const RAPID_BURST_MS = 4000;

function unwrapRow(raw) {{
  if (Array.isArray(raw)) return raw[0] || {{}};
  return raw && typeof raw === 'object' ? raw : {{}};
}}

function isDeferralAck(text) {{
  const s = String(text || '').trim();
  if (!s) return false;
  const low = s.toLowerCase().replace(/[!.,?]/g, '').replace(/\\s+/g, ' ').trim();
  if (/^(main|mein)\\s+dekh\\s+let[ai]\\s+hu$/.test(low)) return true;
  if (/^(main|mein)\\s+soch(?:ta|ti)\\s+hu$/.test(low)) return true;
  if (/^(baad mein|kal|phir)\\s+(?:baat|dekhenge|batana)/.test(low)) return true;
  if (s.length <= 28 && /^(ok|thanks|thik)[\\s,]/.test(low) && /dekh|soch|baad/.test(low)) return true;
  return false;
}}

function resolveLeadUuid() {{
  const sources = [
    () => $input.first().json,
    () => $('Rule-Based Scoring Engine').first().json,
    () => $('Read Leads - Reply Detection').first().json,
    () => $('Persist Lead - Supabase').first().json,
    () => $('Normalize Lead Data').first().json,
  ];
  for (const fn of sources) {{
    try {{
      const row = unwrapRow(fn());
      const id = String(row.id || '').trim();
      if (id) return id;
    }} catch (e) {{}}
  }}
  return '';
}}

function resolveInboundEventId() {{
  try {{
    const prep = $('Prep Existing Payload').first().json || {{}};
    if (prep.dedup_event_id) return String(prep.dedup_event_id).trim();
  }} catch (e) {{}}
  try {{
    const ded = $('Dedup Inbound Message').first().json || {{}};
    if (ded.dedup_event_id) return String(ded.dedup_event_id).trim();
  }} catch (e1) {{}}
  try {{
    const wh = $('Incoming Reply').first().json || {{}};
    const body = wh.body || wh;
    if (body.dedup_event_id) return String(body.dedup_event_id).trim();
  }} catch (e2) {{}}
  try {{
    const ex = $('Extract Phone Number').first().json || {{}};
    const mid = String(ex.message_id || ex.whatsapp_message_id || '').trim();
    if (mid) return `inbound:wa:${{mid}}`;
  }} catch (e3) {{}}
  return '';
}}

function resolveInboundText() {{
  try {{
    const rb = unwrapRow($('Rule-Based Scoring Engine').first().json || {{}});
    const t = String(rb.message_body || rb.message || rb.text || '').trim();
    if (t) return t;
  }} catch (e) {{}}
  try {{
    const ex = $('Extract Phone Number').first().json || {{}};
    return String(ex.text || ex.message_body || '').trim();
  }} catch (e2) {{}}
  return '';
}}

function resolveReplyText() {{
  try {{
    const p = $('Parse Enhanced Reply').first().json || {{}};
    const t = String(p.reply_text || '').trim();
    if (t) return t;
  }} catch (e) {{}}
  const j = $input.first().json || {{}};
  return String(j.reply_text || '').trim();
}}

function resolveSuppressSend() {{
  try {{
    const p = $('Parse Enhanced Reply').first().json || {{}};
    if (p.suppress_send === true || String(p.suppress_send).toLowerCase() === 'true') return true;
  }} catch (e) {{}}
  return false;
}}

async function postIdempotency(eventId) {{
  const supabaseUrl = String($env.SUPABASE_URL || '').replace(/\\/$/, '');
  const key = $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !key) return {{ claimed: false, reason: 'missing_config' }};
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
        event_id: eventId,
        payload: {{ path: 'outbound_send', event_id: eventId }},
        processed_at: new Date().toISOString(),
      }},
    }});
    return {{ claimed: true, reason: 'claimed', event_id: eventId }};
  }} catch (e) {{
    const sc = Number(e.statusCode || e.httpCode || e.status || 0);
    const msg = String((e && e.message) || e);
    if (sc === 409 || /409|23505|duplicate key|already exists/i.test(msg)) {{
      return {{ claimed: false, reason: 'duplicate_outbound', event_id: eventId }};
    }}
    return {{ claimed: false, reason: 'claim_error', detail: msg.slice(0, 200), event_id: eventId }};
  }}
}}

async function tryClaimOutbound(leadUuid, inboundEventId, inboundText) {{
  if (isDeferralAck(inboundText)) {{
    return {{ claimed: false, reason: 'soft_ack_skip' }};
  }}

  if (inboundEventId) {{
    const msgId = `outbound:${{leadUuid}}:${{inboundEventId.replace(/^inbound:/, '')}}`;
    const msgClaim = await postIdempotency.call(this, msgId);
    if (!msgClaim.claimed) {{
      return {{ claimed: false, reason: 'duplicate_outbound', event_id: msgClaim.event_id || msgId }};
    }}
    return {{ claimed: true, reason: 'claimed', event_id: msgClaim.event_id || msgId }};
  }}

  const burstId = `outbound:${{leadUuid}}:rapid:${{Math.floor(Date.now() / RAPID_BURST_MS)}}`;
  const burst = await postIdempotency.call(this, burstId);
  if (!burst.claimed) {{
    return {{ claimed: false, reason: 'burst_coalesce', event_id: burst.event_id || burstId }};
  }}
  return {{ claimed: true, reason: 'claimed', event_id: burst.event_id || burstId }};
}}

let lead = unwrapRow($input.first().json || {{}});
const leadUuid = resolveLeadUuid();
const inboundEventId = resolveInboundEventId();
const inboundText = resolveInboundText();
const replyText = resolveReplyText();
const suppressSend = resolveSuppressSend();

if (suppressSend || !replyText) {{
  return [{{
    json: {{
      ...lead,
      id: leadUuid || lead.id,
      reply_text: '',
      outbound_cooldown_skip: true,
      cooldown_reason: suppressSend ? 'suppress_send' : 'empty_reply',
    }},
  }}];
}}

const leadDnd = lead.dnd === true || String(lead.dnd).toLowerCase() === 'true';
if (leadDnd && !inboundEventId) {{
  return [{{ json: {{ ...lead, reply_text: replyText, outbound_cooldown_skip: true, cooldown_reason: 'dnd' }} }}];
}}

if (!leadUuid) {{
  return [{{ json: {{ ...lead, reply_text: replyText, outbound_cooldown_skip: true, cooldown_reason: 'no_lead_uuid_fail_closed' }} }}];
}}

const claim = await tryClaimOutbound.call(this, leadUuid, inboundEventId, inboundText);
if (!claim.claimed) {{
  return [{{
    json: {{
      ...lead,
      id: leadUuid,
      reply_text: replyText,
      outbound_cooldown_skip: true,
      cooldown_reason: claim.reason,
      cooldown_event_id: claim.event_id || '',
    }},
  }}];
}}

return [{{ json: {{ ...lead, id: leadUuid, reply_text: replyText, outbound_cooldown_skip: false, dnd: false }} }}];
"""

RBSE_DND_MARKER = "[ivvlyn] clear dnd on inbound re-engagement"
RBSE_DND_OLD = "  let dnd = lead.dnd || false;\n"
RBSE_DND_NEW = (
    "  let dnd = lead.dnd || false;\n"
    "  const __inboundMsg = String(lead.message_body || lead.text || '').trim();\n"
    "  const __syntheticFirstTouchNoReply = __inboundMsg && !lead.last_reply_at && !lead.last_customer_message_at && (\n"
    "    /^meta lead form submission\\b/i.test(__inboundMsg) ||\n"
    "    /^interested in .{2,80}(,\\s*)?send me details\\b/i.test(__inboundMsg) ||\n"
    "    /^interested in .{2,80}#[a-z0-9 _-]+$/i.test(__inboundMsg)\n"
    "  );\n"
    "  if (__syntheticFirstTouchNoReply) {\n"
    "    signals.positive_engagement = false;\n"
    "    signals.brochure_requested = false;\n"
    "    signals.price_asked = false;\n"
    "    signals.location_asked = false;\n"
    "    signals.callback_requested = false;\n"
    "    signals.site_visit_requested = false;\n"
    "    signals.weak_reply = true;\n"
    "  }\n"
    "  if (__inboundMsg && !__syntheticFirstTouchNoReply && !(signals.remove_requested || signals.spam_or_abuse || lead.intent === 'remove_request')) {\n"
    "    dnd = false;\n"
    "  }\n"
)


def _node_names(w: dict) -> set[str]:
    return {n.get("name") for n in w.get("nodes", []) if n.get("name")}


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def ensure_outbound_cooldown_nodes(w: dict) -> None:
    update = _node_by_name(w, "Update Lead - Enhanced")
    send = _node_by_name(w, "Send Enhanced WA Reply")
    ux, uy = (update.get("position") if update else [2240, 3056])
    sx, sy = (send.get("position") if send else [2240, 3536])

    if not _node_by_name(w, "Outbound Cooldown Guard"):
        w.setdefault("nodes", []).append(
            {
                "parameters": {"jsCode": OUTBOUND_COOLDOWN_JS},
                "id": str(uuid.uuid4()),
                "name": "Outbound Cooldown Guard",
                "type": "n8n-nodes-base.code",
                "typeVersion": 2,
                "position": [ux, sy],
            }
        )

    if not _node_by_name(w, "Outbound Cooldown Skip?"):
        w.setdefault("nodes", []).append(
            {
                "parameters": {
                    "conditions": {
                        "options": {
                            "caseSensitive": False,
                            "leftValue": "",
                            "typeValidation": "loose",
                            "version": 1,
                        },
                        "conditions": [
                            {
                                "id": str(uuid.uuid4()),
                                "leftValue": "={{ $json.outbound_cooldown_skip }}",
                                "operator": {"type": "boolean", "operation": "true"},
                            }
                        ],
                        "combinator": "and",
                    },
                    "options": {},
                },
                "id": str(uuid.uuid4()),
                "name": "Outbound Cooldown Skip?",
                "type": "n8n-nodes-base.if",
                "typeVersion": 2.3,
                "position": [sx - 96, sy],
            }
        )

    if not _node_by_name(w, "NoOp - Outbound Cooldown"):
        w.setdefault("nodes", []).append(
            {
                "parameters": {},
                "id": str(uuid.uuid4()),
                "name": "NoOp - Outbound Cooldown",
                "type": "n8n-nodes-base.noOp",
                "typeVersion": 1,
                "position": [sx - 96, sy + 128],
            }
        )


def patch_outbound_cooldown_guard_js(w: dict) -> None:
    ensure_outbound_cooldown_nodes(w)
    for n in w.get("nodes", []):
        if n.get("name") != "Outbound Cooldown Guard":
            continue
        n.setdefault("parameters", {})["jsCode"] = OUTBOUND_COOLDOWN_JS
        return
    raise SystemExit("Outbound Cooldown Guard node not found")


def patch_rbse_clear_dnd_on_inbound(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Rule-Based Scoring Engine":
            continue
        code = n.get("parameters", {}).get("jsCode", "")
        already_marker = RBSE_DND_MARKER in code
        legacy_simple = (
            "  let dnd = lead.dnd || false;\n"
            "  const __inboundMsg = String(lead.message_body || lead.text || '').trim();\n"
            "  if (__inboundMsg && !(signals.remove_requested || signals.spam_or_abuse || lead.intent === 'remove_request')) {\n"
            "    dnd = false;\n"
            "  }\n"
        )
        if RBSE_DND_OLD in code:
            code = code.replace(RBSE_DND_OLD, RBSE_DND_NEW, 1)
            code = code.replace(
                "  const __inboundMsg = String(lead.message_body || lead.text || '').trim();\n"
                "  if (__inboundMsg && !(signals.remove_requested || signals.spam_or_abuse || lead.intent === 'remove_request')) {\n"
                "    dnd = false;\n"
                "  }\n",
                "",
                1,
            )
        elif legacy_simple in code:
            code = code.replace(legacy_simple, RBSE_DND_NEW, 1)
        elif "__syntheticFirstTouchNoReply" not in code:
            code = re.sub(
                r"let dnd = lead\.dnd \|\| false;",
                RBSE_DND_NEW.strip(),
                code,
                count=1,
            )
        synthetic_reset = (
            "  if (__syntheticFirstTouchNoReply) {\n"
            "    score = Math.min(score, 25);\n"
            "  }\n"
            "  \n"
        )
        if "__syntheticFirstTouchNoReply" in code and synthetic_reset.strip() not in code:
            code = code.replace("  // Clamp 0-100\n", synthetic_reset + "  // Clamp 0-100\n", 1)
        if not already_marker:
            code = f"// {RBSE_DND_MARKER}\n" + code.lstrip()
        n["parameters"]["jsCode"] = code
        return
    raise SystemExit("Rule-Based Scoring Engine node not found")


def patch_reply_send_connections(w: dict) -> None:
    """Update Lead → Outbound Cooldown Guard → Send (not direct — keeps idempotency guard in path)."""
    ensure_outbound_cooldown_nodes(w)
    names = _node_names(w)
    required = [
        "Update Lead - Enhanced",
        "Outbound Cooldown Guard",
        "Outbound Cooldown Skip?",
        "Send Enhanced WA Reply",
        "Log Outbound Message",
    ]
    missing = [n for n in required if n not in names]
    if missing:
        raise SystemExit(f"patch_outbound_cooldown_guard: missing nodes: {missing}")

    con = w.setdefault("connections", {})
    update = "Update Lead - Enhanced"
    guard = "Outbound Cooldown Guard"
    skip = "Outbound Cooldown Skip?"
    send_wa = "Send Enhanced WA Reply"
    log_out = "Log Outbound Message"
    zoho = "Prep Zoho Payload"

    update_row = [{"node": guard, "type": "main", "index": 0}]
    if zoho in names:
        update_row.append({"node": zoho, "type": "main", "index": 0})
    con[update] = {"main": [update_row]}

    con[guard] = {"main": [[{"node": skip, "type": "main", "index": 0}]]}
    con[skip] = {
        "main": [
            [{"node": "NoOp - Outbound Cooldown", "type": "main", "index": 0}],
            [{"node": send_wa, "type": "main", "index": 0}],
        ]
    }
    con[send_wa] = {"main": [[{"node": log_out, "type": "main", "index": 0}]]}


def patch_outbound_cooldown_guard(w: dict) -> dict:
    patch_outbound_cooldown_guard_js(w)
    patch_rbse_clear_dnd_on_inbound(w)
    patch_reply_send_connections(w)
    return w


def main() -> None:
    import sys

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    wf = json.loads(path.read_text(encoding="utf-8"))
    patch_outbound_cooldown_guard(wf)
    sys.stdout.write(json.dumps(wf))


if __name__ == "__main__":
    main()
