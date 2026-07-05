#!/usr/bin/env python3
"""
First-touch CTWA / inbound welcome: one intro, full Claude body, brochure PDF for any matched project.

Applied by deploy-natural-vaani-reply.py after patch_whatsapp_templates.
"""

from __future__ import annotations

import json
import uuid
from typing import Any

MARKER = "[ivvlyn] welcome first touch v4 organic-greeting"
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
    "  const formKind = String(nd.form_kind || nd.extra?.form_kind || bm.form_kind || '').toLowerCase();"
    "  const formId = String(nd.form_id || nd.extra?.form_id || '').trim();"
    "  const isBroker = formKind === 'brokers' || formId === '1545979390490154'"
    "    || String(bm.primary_project?.name || bm.project_slug || '').toLowerCase() === 'brokers-form';"
    "  const projectName = String("
    "    bm.primary_project?.display_name || bm.primary_project_name || bm.primary_project?.name ||"
    "    nd.project || nd.property_interest || nd.primary_project_name || 'our project'"
    "  ).trim();"
    "  const brochure = String(bm.primary_brochure_url || bm.alternate_brochure_url || '').trim();"
    "  const who = firstName(nd.name);"
    "  const leadMsg = String(nd.message || nd.message_text || 'property inquiry').trim();"
    "  const brokerCatalog ="
    "    'SSG ke active projects — Aapke clients ke liye:\\n'"
    "    + '1) Singapore One Street — LIG Square commercial (showrooms, shops, offices)\\n'"
    "    + '2) Singapore Marina — Vijay Nagar premium 3 & 4 BHK apartments\\n'"
    "    + '3) Singapore Miracle — Navlakha mixed-use flats + commercial\\n'"
    "    + '4) The Grand Virasat — 200-acre plotted township, AB Bypass\\n'"
    "    + '5) The Grand Riyasat — Super Corridor, 1800 sqft plots (~90% ready)\\n'"
    "    + '6) King Estate Maharaja — Super Corridor, 1000/1800 sqft plots (~90% ready)\\n'"
    "    + '7) Singapore Oracle City — Rau Bypass plotted development\\n'"
    "    + '8) Luxuria — Gari Pipalya affordable plots\\n\\n'"
    "    + 'Jis project par brochure ya site visit chahiye, project ka naam reply karein (jaise Marina / Riyasat / Virasat).';"
    "  const userPrompt = isBroker"
    "    ? ('NEW BROKER / CHANNEL PARTNER LEAD — WhatsApp first touch. Intro VIDEO already sent; do NOT mention video.\\n'"
    "      + 'Customer name: ' + who + '\\n'"
    "      + 'Source: ' + String(nd.source || 'meta_lead_form') + '\\n\\n'"
    "      + 'Write ONE complete WhatsApp message (customer-visible only):\\n'"
    "      + '1) Open with exactly ONE greeting line: Hi ' + who + '! Main Vaani hoon, Sarthak Singapore Group se.\\n'"
    "      + '2) One warm line that they are a valued broker/channel partner and SSG (Sarthak Singapore Group) has multiple active projects for their clients.\\n'"
    "      + '3) Paste this project catalog (keep numbering, one line per project):\\n' + brokerCatalog + '\\n'"
    "      + '4) End asking which project their client is interested in (name the project).\\n'"
    "      + 'Rules: Hinglish OK. Feminine Hindi (karti, bheji). Do NOT send a single-project brochure yet. "
    "Return ONLY message text.')"
    "    : (bm.organic_greeting && !nd.ctwa_matched && !bm.ctwa_matched"
    "      ? ('NEW ORGANIC WHATSAPP LEAD — bare greeting (Hi/Hello). Intro VIDEO already sent; do NOT mention video.\\n'"
    "        + 'Customer name: ' + who + '\\n'"
    "        + 'Their message: ' + leadMsg + '\\n\\n'"
    "        + 'Write ONE complete WhatsApp message (customer-visible only):\\n'"
    "        + '1) Open: Hi ' + who + '! Main Vaani hoon, Sarthak Singapore Group se.\\n'"
    "        + '2) One line that SSG has multiple premium projects in Indore (apartments, commercial, plots).\\n'"
    "        + '3) Ask what type of property they are looking for — do NOT pitch a single project yet.\\n'"
    "        + 'Rules: Hinglish OK. Feminine Hindi. No brochure URL yet. Return ONLY message text.')"
    "      : ('NEW LEAD — WhatsApp first touch. A trust intro VIDEO was already sent in the previous bubble; do NOT mention video.\\n' +"
    "    'Customer name: ' + who + '\\n' +"
    "    'Their message: ' + leadMsg + '\\n' +"
    "    'Source: ' + String(nd.source || 'whatsapp') + '\\n' +"
    "    'Matched project: ' + projectName + '\\n' +"
    "    'Brochure URL (MUST paste on its own line when available): ' + (brochure || 'NOT_IN_DB') + '\\n\\n' +"
    "    (String(nd.source || bm.source || '').toLowerCase().includes('ctwa') || nd.ctwa_matched || bm.ctwa_matched"
    "      ? 'CTWA AD CLICK: Customer chose THIS project from the ad. Talk ONLY about ' + projectName + '. "
    "Do NOT recommend or cross-sell other projects (no Marina/Miracle/Virasat pivot). "
    "Use ONLY the brochure URL above — never another project brochure.\\n\\n'"
    "      : '') +"
    "    'Write ONE complete WhatsApp message (customer-visible only):\\n' +"
    "    '1) Open with exactly ONE greeting line: Hi ' + who + '! Main Vaani hoon, Sarthak Singapore Group se.\\n' +"
    "    '2) 2–3 short lines about ' + projectName + ' (location, type, premium positioning).\\n' +"
    "    (brochure ? '3) Share brochure in same message: e.g. Yeh lo brochure — saari details isme hain.\\nThen paste this URL alone on the next line:\\n' + brochure + '\\n' : '3) If no brochure URL, say you will share details shortly — do NOT promise PDF without URL.\\n') +"
    "    '4) End with ONE engaging question (BHK / budget / site visit / commercial vs residential as relevant).\\n' +"
    "    'Rules: Same language as customer (Hinglish if they used English+Hindi mix). Feminine Hindi for Vaani (karti, bheji). ' +"
    "    'Do NOT write a second Hi ' + who + ' line. Do NOT return only the greeting — minimum 4 lines total. ' +"
    "    'Return ONLY the message text, no JSON, no markdown.'));"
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

function buildOrganicGreetingWelcome(lead) {{
  const who = toDisplayFirstName(lead?.name) || 'there';
  return (
    'Hi ' + who + '! 😊 Main Vaani hoon, Sarthak Singapore Group se.\\n\\n' +
    'Indore mein hamare kai premium projects hain — apartments, commercial aur plotted townships.\\n\\n' +
    'Aap kis type ki property dekh rahe hain? Project ka naam bata dijiye (jaise Marina / Riyasat / Miracle) — main brochure aur site visit details arrange kar deti hoon.'
  );
}}

function buildBrokerWelcomeMessage(lead) {{
  const who = toDisplayFirstName(lead?.name) || 'there';
  const catalog =
    'SSG ke active projects — Aapke clients ke liye:\\n' +
    '1) Singapore One Street — LIG Square commercial (showrooms, shops, offices)\\n' +
    '2) Singapore Marina — Vijay Nagar premium 3 & 4 BHK apartments\\n' +
    '3) Singapore Miracle — Navlakha mixed-use flats + commercial\\n' +
    '4) The Grand Virasat — 200-acre plotted township, AB Bypass\\n' +
    '5) The Grand Riyasat — Super Corridor, 1800 sqft plots (~90% ready)\\n' +
    '6) King Estate Maharaja — Super Corridor, 1000/1800 sqft plots (~90% ready)\\n' +
    '7) Singapore Oracle City — Rau Bypass plotted development\\n' +
    '8) Luxuria — Gari Pipalya affordable plots';
  return (
    'Hi ' + who + '! 😊 Main Vaani hoon, Sarthak Singapore Group se.\\n\\n' +
    'Aap hamare valued channel partner ho — SSG ke paas aapke clients ke liye multiple active, RERA registered projects hain:\\n\\n' +
    catalog +
    '\\n\\nJis project par brochure ya site visit chahiye, project ka naam reply karein (jaise Marina / Riyasat / Virasat).'
  );
}}

function isBrokerLead(lead, bm) {{
  const kind = String(lead?.form_kind || lead?.extra?.form_kind || bm?.form_kind || '').toLowerCase();
  const fid = String(lead?.form_id || lead?.extra?.form_id || '').trim();
  if (kind === 'brokers' || fid === '1545979390490154') return true;
  const slug = String(bm?.primary_project?.name || bm?.project_slug || '').toLowerCase();
  return slug === 'brokers-form';
}}

function buildWelcomeMessage(lead, bm) {{
  if (isBrokerLead(lead, bm)) return '';
  if (bm.organic_greeting && !bm.ctwa_matched) return buildOrganicGreetingWelcome(lead);
  const who = toDisplayFirstName(lead?.name) || 'there';
  const proj = bm.primary_project || {{}};
  const projectName = String(
    proj.display_name || bm.primary_project_name || proj.name || 'our project'
  ).trim();
  const brochure = String(
    bm.primary_brochure_url || bm.alternate_brochure_url || proj.brochure_url || ''
  ).trim();
  const loc = String(bm.primary_location_text || proj.location_text || '').trim();
  let pitch = String(proj.description || '').trim();
  if (!pitch || pitch.length < 40) {{
    pitch = projectName + (loc ? (' — ' + loc) : '') + ' hamara premium project hai.';
  }}
  let msg = 'Hi ' + who + '! 😊 Main Vaani hoon, Sarthak Singapore Group se.\\n\\n' + pitch;
  if (brochure) {{
    msg += '\\n\\nYeh lo brochure — saari details isme hain:\\n' + brochure;
  }}
  msg += '\\n\\nKya main aapke liye site visit ya aur details share karoon?';
  return msg;
}}

function buildWelcomeFallback(lead, bm) {{
  return buildWelcomeMessage(lead, bm);
}}

const current = $input.first().json || {{}};
const client = $('Clean Client Config').first().json || {{}};
const lead = $('Normalize Lead Data').first().json || {{}};
const bm = $('Budget Matcher').first().json || {{}};

if (isBrokerLead(lead, bm)) {{
  return [];
}}

const rawToken = String(client.whatsapp_access_token || '');
const cleanToken = rawToken.replace(/[\\r\\n\\t \\u00a0]+/g, '').trim();

let text = buildWelcomeMessage(lead, bm);
const claudeText = extractClaudeText($('Claude API - Generate Message').first().json);
if (claudeText && claudeText.length >= 40) {{
  text = claudeText;
}}
if (!text || text.length < 40) {{
  text = buildWelcomeFallback(lead, bm);
}}
// Always enforce matched-project brochure from Budget Matcher (Claude may hallucinate wrong PDF).
{{
  const broker = isBrokerLead(lead, bm);
  const forcedBrochure = String(bm.primary_brochure_url || bm.alternate_brochure_url || '').trim();
  if (!broker && !bm.organic_greeting && forcedBrochure) {{
    text = text.replace(/https?:\\/\\/drive\\.google\\.com\\/[^\\s)]+/gi, forcedBrochure);
    if (!text.includes(forcedBrochure)) {{
      text += '\\n\\nYeh lo brochure — saari details isme hain:\\n' + forcedBrochure;
    }}
  }}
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
      primary_video_url: String(
        bm.primary_video_url || (bm.primary_project && bm.primary_project.video_url) || ''
      ).trim(),
      primary_brochure_url: String(bm.primary_brochure_url || '').trim(),
      primary_project_name: String(
        bm.primary_project_name || (bm.primary_project && bm.primary_project.display_name) || ''
      ).trim(),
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
