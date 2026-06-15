#!/usr/bin/env python3
"""
First-touch CTWA / inbound welcome: one intro, full Claude body, brochure PDF for any matched project.

Applied by deploy-natural-vaani-reply.py after patch_whatsapp_templates.
"""

from __future__ import annotations

import json
import uuid
from typing import Any

MARKER = "[ivvlyn] welcome first touch v2"
NODE_CTX = "Welcome Brochure Context"

WELCOME_CTX_JS = f"""// {MARKER}
const bm = $('Budget Matcher').first().json || {{}};
const nl = $('Normalize Lead Data').first().json || {{}};
let persist = {{}};
try {{ persist = $('Persist Lead - Supabase').first().json || {{}}; }} catch (e) {{}}
const row = Array.isArray(persist) ? (persist[0] || {{}}) : persist;
const msg = String(
  nl.message || nl.message_text || nl.message_body || bm.message || bm.message_body || ''
).trim();
return [{{
  json: {{
    ...nl,
    ...bm,
    ...row,
    message_body: msg,
    phone: nl.phone || row.phone || bm.phone,
    stage: String(row.stage || nl.stage || bm.stage || 'new'),
    brochure_sent: !!(row.brochure_sent || nl.brochure_sent),
    alternate_brochure_sent: !!(row.alternate_brochure_sent || nl.alternate_brochure_sent),
  }},
}}];
"""

CLAUDE_WELCOME_JSON_BODY = (
    "={{ JSON.stringify((() => {"
    "  const r = $('Fetch Client Config').first().json;"
    "  const fc = Array.isArray(r) ? (r[0] || {}) : (r || {});"
    "  const nd = $('Normalize Lead Data').item.json;"
    "  const bm = $('Budget Matcher').first().json;"
    "  function firstName(raw) {"
    "    const n = String(raw || '').trim();"
    "    if (!n) return 'there';"
    "    const low = n.toLowerCase();"
    "    if (/^(test|whatsapp lead|unknown|user|lead|customer|demo)$/.test(low)) return 'there';"
    "    const f = n.split(/\\s+/)[0] || '';"
    "    if (/^(test|demo)$/i.test(f)) return 'there';"
    "    return f;"
    "  }"
    "  const projectName = String("
    "    bm.primary_project?.display_name || bm.primary_project_name || bm.primary_project?.name ||"
    "    nd.project || nd.property_interest || nd.primary_project_name || 'our project'"
    "  ).trim();"
    "  const brochure = String(bm.primary_brochure_url || bm.alternate_brochure_url || '').trim();"
    "  const who = firstName(nd.name);"
    "  const leadMsg = String(nd.message || nd.message_text || 'property inquiry').trim();"
    "  const userPrompt ="
    "    'NEW LEAD — WhatsApp first touch. A trust intro VIDEO was already sent in the previous bubble; do NOT mention video.\\n' +"
    "    'Customer name: ' + who + '\\n' +"
    "    'Their message: ' + leadMsg + '\\n' +"
    "    'Source: ' + String(nd.source || 'whatsapp') + '\\n' +"
    "    'Matched project: ' + projectName + '\\n' +"
    "    'Brochure URL (MUST paste on its own line when available): ' + (brochure || 'NOT_IN_DB') + '\\n\\n' +"
    "    'Write ONE complete WhatsApp message (customer-visible only):\\n' +"
    "    '1) Open with exactly ONE greeting line: Hi ' + who + '! Main Vaani hoon, Sarthak Singapore Group se.\\n' +"
    "    '2) 2–3 short lines about ' + projectName + ' (location, type, premium positioning).\\n' +"
    "    (brochure ? '3) Share brochure in same message: e.g. Yeh lo brochure — saari details isme hain.\\nThen paste this URL alone on the next line:\\n' + brochure + '\\n' : '3) If no brochure URL, say you will share details shortly — do NOT promise PDF without URL.\\n') +"
    "    '4) End with ONE engaging question (BHK / budget / site visit / commercial vs residential as relevant).\\n' +"
    "    'Rules: Same language as customer (Hinglish if they used English+Hindi mix). Feminine Hindi for Vaani (karti, bheji). ' +"
    "    'Do NOT write a second Hi ' + who + ' line. Do NOT return only the greeting — minimum 4 lines total. ' +"
    "    'Return ONLY the message text, no JSON, no markdown.';"
    "  return {"
    "    model: fc.claude_model || 'claude-haiku-4-5-20251001',"
    "    max_tokens: (() => { const v = fc.max_tokens; const n = parseInt(String(v ?? ''), 10); return Number.isFinite(n) && n > 0 ? n : 700; })(),"
    "    system: String(fc.system_prompt || ''),"
    "    messages: [{ role: 'user', content: userPrompt }],"
    "  };"
    "})()) }}"
)


def _ensure_welcome_ctx_node(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") == NODE_CTX:
            n.setdefault("parameters", {})["jsCode"] = WELCOME_CTX_JS
            return
    send = next((n for n in w.get("nodes", []) if n.get("name") == "Send WhatsApp to Lead"), None)
    sx, sy = (send.get("position") or [2700, 5800]) if send else [2700, 5800]
    w.setdefault("nodes", []).append(
        {
            "parameters": {"jsCode": WELCOME_CTX_JS},
            "id": str(uuid.uuid4()),
            "name": NODE_CTX,
            "type": "n8n-nodes-base.code",
            "typeVersion": 2,
            "position": [sx + 280, sy + 200],
        }
    )


def _patch_welcome_brochure_wiring(w: dict) -> None:
    _ensure_welcome_ctx_node(w)
    con = w.setdefault("connections", {})
    swa = con.setdefault("Send WhatsApp to Lead", {}).setdefault("main", [[]])[0]
    targets = {(x.get("node"), x.get("index")) for x in swa if isinstance(x, dict)}
    if (NODE_CTX, 0) not in targets:
        swa.append({"node": NODE_CTX, "type": "main", "index": 0})
    con[NODE_CTX] = {"main": [[{"node": "Brochure Gate", "type": "main", "index": 0}]]}


def _patch_claude_welcome_message(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Claude API - Generate Message":
            continue
        n.setdefault("parameters", {})["jsonBody"] = CLAUDE_WELCOME_JSON_BODY
        return
    raise SystemExit("Claude API - Generate Message node not found")


PREPARE_WA_JS = f"""// {MARKER} prepare wa — read Claude node, not Supabase log response
function extractClaudeText(raw) {{
  let r = raw || {{}};
  if (r.body && typeof r.body === 'object' && !Array.isArray(r.body)) r = r.body;
  if (typeof r === 'string') {{
    try {{ r = JSON.parse(r); }} catch (e) {{ return String(r).trim(); }}
  }}
  const blocks = r.content;
  if (Array.isArray(blocks)) {{
    const chunks = [];
    for (const b of blocks) {{
      if (!b || b.type === 'thinking' || b.type === 'redacted_thinking') continue;
      if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) chunks.push(b.text.trim());
    }}
    if (chunks.length) return chunks.join('\\n\\n').trim();
  }}
  return String(r.content?.[0]?.text || r.text || '').trim();
}}

function buildWelcomeMessage(lead, bm) {{
  const who = toDisplayFirstName(lead?.name) || 'there';
  const hints = [
    bm.primary_project?.display_name,
    bm.primary_project_name,
    bm.primary_project?.name,
    lead.primary_project_name,
    lead.property_interest,
    lead.project,
    lead.ad_project,
    lead.message,
  ]
    .map((s) => String(s || '').toLowerCase())
    .join(' ');

  const projects = [
    {{
      keys: ['marina', 'singapore marina'],
      pitch:
        'Singapore Marina hamare premium residential project hai — Mahalaxmi Nagar mein, Bombay Hospital ke paas. 3 BHK aur 4 BHK apartments hain, swimming pool, gym, theatre, saari luxury amenities ke saath.',
      brochure:
        'https://drive.google.com/file/d/1ktab6kgQSJqD2nFhlKThlQB6p-j7m5YN/view?usp=sharing',
      question: 'Aap 3 BHK ya 4 BHK dekh rahe hain?',
    }},
    {{
      keys: ['one street', 'onestreet'],
      pitch:
        'Singapore One Street hamara prime commercial & retail project hai — high footfall location par. Shops, showrooms aur offices ke liye strong investment opportunity hai.',
      brochure:
        'https://drive.google.com/file/d/1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW/view?usp=sharing',
      question: 'Commercial ya retail mein interest hai? Batayein, main details share karti hoon.',
    }},
    {{
      keys: ['miracle', 'singapore miracle'],
      pitch:
        'Singapore Miracle thoughtfully planned residential project hai Indore mein — premium finishes aur smart layouts ke saath everyday convenience ke liye.',
      brochure:
        'https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing',
      question: 'Kya main aapke liye site visit arrange kar doon?',
    }},
    {{
      keys: ['grand virasat', 'grandvirasat', 'virasat'],
      pitch:
        'The Grand Virasat ek premium plotted township hai — Balya Kheda, AB Bypass Road par. 4000, 8000 aur 12000 sqft ke plots hain, wide roads aur themed gardens ke saath.',
      brochure:
        'https://drive.google.com/file/d/121pY5WL62w4yphKQXbSDdYYi6Aib1m-U/view?usp=sharing',
      question:
        'Aap kaunsa plot size prefer karenge — 4,000 sqft, 8,000 sqft ya 12,000 sqft?',
    }},
    {{
      keys: ['luxuria'],
      pitch:
        'Luxuria upscale amenities, elegant design aur Sarthak Singapore Group ki trusted quality ke saath premium living ka experience deta hai.',
      brochure: '',
      question: 'Kya aap site visit schedule karna chahenge?',
    }},
  ];

  let picked = null;
  for (const p of projects) {{
    if (p.keys.some((k) => hints.includes(k))) {{
      picked = p;
      break;
    }}
  }}
  if (!picked) picked = projects[0];

  const brochure = String(
    bm.primary_brochure_url || bm.alternate_brochure_url || picked.brochure || ''
  ).trim();

  let msg = 'Hi ' + who + '! 😊 Main Vaani hoon, Sarthak Singapore Group se.\\n\\n' + picked.pitch;
  if (brochure) {{
    msg += '\\n\\nYeh lo brochure — saari details isme hain:\\n' + brochure;
  }}
  msg += '\\n\\n' + picked.question;
  return msg;
}}

function buildWelcomeFallback(lead, bm) {{
  return buildWelcomeMessage(lead, bm);
}}

const current = $input.first().json || {{}};
const client = $('Clean Client Config').first().json || {{}};
const lead = $('Normalize Lead Data').first().json || {{}};
const bm = $('Budget Matcher').first().json || {{}};

const rawToken = String(client.whatsapp_access_token || '');
const cleanToken = rawToken.replace(/[\\r\\n\\t \\u00a0]+/g, '').trim();

let text = buildWelcomeMessage(lead, bm);
const claudeText = extractClaudeText($('Claude API - Generate Message').first().json);
if (!text || text.length < 40) {{
  text = claudeText || text;
}}
if (!text || text.length < 40) {{
  text = buildWelcomeFallback(lead, bm);
}}

const phoneDigits = String(current.phone || lead.phone || '').replace(/\\D/g, '').trim();

return [
  {{
    json: {{
      ...current,
      wa_phone_id: String(client.whatsapp_phone_id || '').trim(),
      wa_token: cleanToken,
      wa_auth_header: `Bearer ${{cleanToken}}`,
      wa_message_text: polishVaaniMessage(text, String(lead.name || current.name || '').trim()),
      wa_to: phoneDigits,
    }},
  }},
];
"""


def _patch_prepare_wa_request(w: dict) -> None:
    """Read Claude from its node; never from Log Inbound Supabase response."""
    import importlib.util
    from pathlib import Path

    helpers_path = Path(__file__).resolve().parent / "vaani_voice_js.py"
    spec = importlib.util.spec_from_file_location("vaani_voice_js", helpers_path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    helpers = mod.VAANI_VOICE_HELPERS_JS

    for n in w.get("nodes", []):
        if n.get("name") != "Prepare WA Request":
            continue
        n.setdefault("parameters", {})["jsCode"] = helpers + "\n" + PREPARE_WA_JS
        return
    raise SystemExit("Prepare WA Request node not found")


def _patch_prepare_wa_text_only(w: dict) -> None:
    _patch_prepare_wa_request(w)


def patch_welcome_first_touch(w: dict) -> dict:
    _patch_claude_welcome_message(w)
    _patch_prepare_wa_text_only(w)
    _patch_welcome_brochure_wiring(w)
    return w


if __name__ == "__main__":
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    wf = json.loads(path.read_text(encoding="utf-8"))
    patch_welcome_first_touch(wf)
    sys.stdout.write(json.dumps(wf))
