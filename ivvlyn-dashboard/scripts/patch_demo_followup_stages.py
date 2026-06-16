#!/usr/bin/env python3
"""
Temporary demo webhook: send all follow-up stage messages in sequence to one phone.

POST /webhook/demo-followup-stages
Body: { "phone": "6265447844" }

Remove this patch when demo is done.
"""

from __future__ import annotations

import importlib.util
import json
import uuid
from pathlib import Path
from typing import Any

_vspec = importlib.util.spec_from_file_location(
    "vaani_voice_js", Path(__file__).resolve().parent / "vaani_voice_js.py"
)
_vmod = importlib.util.module_from_spec(_vspec)
assert _vspec.loader is not None
_vspec.loader.exec_module(_vmod)
VAANI_FOLLOWUP_PROMPT_RULES = _vmod.VAANI_FOLLOWUP_PROMPT_RULES
VAANI_VOICE_HELPERS_JS = _vmod.VAANI_VOICE_HELPERS_JS

MARKER = "[ivvlyn] demo followup stages webhook"

SEND_ALL_STAGES_JS = r"""
// """ + MARKER + r"""
""" + VAANI_VOICE_HELPERS_JS + r"""
const body = $('Webhook - Demo Followup Stages').first().json.body || {};
const rawPhone = String(body.phone || '6265447844').replace(/\D/g, '');
const phone = rawPhone.length === 10 ? '91' + rawPhone : rawPhone;

const supabaseUrl = String($env.SUPABASE_URL || '').replace(/\/$/, '');
const supabaseKey = $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !supabaseKey) throw new Error('demo_missing_supabase_env');

async function http(opts) {
  return await this.helpers.httpRequest({ ...opts, json: true });
}

const variants = new Set([phone, '+' + phone]);
if (phone.length === 10) variants.add('91' + phone);
if (phone.startsWith('91') && phone.length > 10) variants.add(phone.slice(2));
const enc = (v) => encodeURIComponent(String(v));
const orExpr = [...variants].filter(Boolean).map((v) => `phone.eq.${enc(v)}`).join(',');

const leadRows = await http.call(this, {
  method: 'GET',
  url: `${supabaseUrl}/rest/v1/leads?or=(${orExpr})&select=*&limit=1`,
  headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
});
const lead = Array.isArray(leadRows) ? (leadRows[0] || {}) : (leadRows || {});
if (!lead.phone) throw new Error(`demo_lead_not_found:${phone}`);

const clientRows = await http.call(this, {
  method: 'GET',
  url: `${supabaseUrl}/rest/v1/clients?id=eq.${lead.client_id}&limit=1&select=*`,
  headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
});
const client = Array.isArray(clientRows) ? (clientRows[0] || {}) : (clientRows || {});

const waPhoneId = String(client.whatsapp_phone_id || $env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim();
const waToken = String(client.whatsapp_access_token || $env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim();
const interaktKey = String($env.INTERAKT_API_KEY || '').trim();
const useInterakt = !!interaktKey && String($env.MESSAGING_PROVIDER || 'auto').toLowerCase() !== 'meta';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stagePrompt(kind) {
  const displayName = toDisplayFirstName(lead.name) || 'there (omit placeholder names in greeting)';
  const interest = lead.bhk_preference || 'property';
  const loc = lead.location_preference || 'Indore';
  const budget = lead.budget || 'flexible';
  const step = lead.follow_up_step || 1;
  const score = lead.score || 25;
  const voiceRules = """ + json.dumps(_vmod.VAANI_FOLLOWUP_PROMPT_RULES) + r""";
  const ctx = `FOLLOW-UP CONTEXT:\nLead first name: ${displayName}\nInterest: ${interest} in ${loc}\nBudget: ${budget}\nFollow-up step: ${step}\nScore: ${score}\n\n`;
  const prompts = {
    properties:
      ctx +
      'Write a WhatsApp property follow-up 130-150 words. Mention 2 specific properties with details. Create urgency. End with weekend site visit offer. Use 4-6 emojis naturally. Sound like a real person, not a bot. Return ONLY the message.' +
      voiceRules,
    urgent:
      ctx +
      'Write an urgent WhatsApp follow-up (80-100 words). Create urgency (limited units/price increase/high demand). Include a clear call-to-action for site visit or reply. Use 2-4 emojis naturally. Sound human, not bot. Return ONLY the message.' +
      voiceRules,
    social:
      ctx +
      'Write a WhatsApp social proof message 120-140 words. Share a specific success story with client testimonial. Make it relatable and inspiring. Soft call-to-action for private showing. Use 3-5 emojis naturally. Sound like sharing a friend\'s success story. Return ONLY the message.' +
      voiceRules,
    comparison:
      ctx +
      'Write a WhatsApp message comparing 3 properties for this lead. For each property include name, location, BHK/size, price range, 3-4 positive highlights (unique strengths only — different pros per project), and approximate EMI. Do NOT mention cons, downsides, negatives, drawbacks, or anything with ❌. Use WhatsApp-friendly formatting (short lines, *bold* for property names). 280-380 words. End with a clear CTA to reply for site visit or a call. Use 3-5 emojis naturally. Return ONLY the message text — no JSON, no HTML, no subject line.' +
      voiceRules,
    breakup:
      ctx +
      'Write a warm goodbye message under 80 words. Tone: Understanding friend, zero pressure. We understand they might be busy, no hard feelings, we\'re here whenever ready. Include 2-3 emojis. Sound human and caring, NOT salesy. Return ONLY the message.' +
      voiceRules,
  };
  return prompts[kind];
}

async function claudeText(userPrompt, polish = true) {
  const res = await http.call(this, {
    method: 'POST',
    url: 'https://api.anthropic.com/v1/messages',
    headers: {
      'x-api-key': $env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: {
      model: String(client.claude_model || 'claude-haiku-4-5-20251001'),
      max_tokens: 900,
      system: String(client.system_prompt || ''),
      messages: [{ role: 'user', content: userPrompt }],
    },
  });
  const text = res?.content?.[0]?.text || '';
  if (!text.trim()) throw new Error('demo_claude_empty');
  const raw = text.trim();
  return polish ? polishVaaniMessage(raw, lead.name) : raw;
}

async function sendWhatsApp(msg) {
  const full = String(msg || '').trim().substring(0, 4096);
  if (!full) throw new Error('demo_empty_message');
  if (useInterakt) {
    let cc = String($env.INTERAKT_COUNTRY_CODE || '+91').trim();
    if (!cc.startsWith('+')) cc = '+' + cc.replace(/\D/g, '');
    let local = phone;
    const ccDigits = cc.replace(/\D/g, '');
    if (local.startsWith(ccDigits) && local.length > 10) local = local.slice(ccDigits.length);
    await http.call(this, {
      method: 'POST',
      url: 'https://api.interakt.ai/v1/public/message/',
      headers: {
        Authorization: 'Basic ' + interaktKey.replace(/[\r\n\t ]+/g, ''),
        'Content-Type': 'application/json',
      },
      body: { countryCode: cc, phoneNumber: local, type: 'Text', data: { message: full } },
    });
    return;
  }
  if (!waPhoneId || !waToken) throw new Error('demo_missing_wa_credentials');
  await http.call(this, {
    method: 'POST',
    url: `https://graph.facebook.com/v18.0/${waPhoneId}/messages`,
    headers: {
      Authorization: 'Bearer ' + waToken.replace(/[\r\n\t \u00a0]+/g, ''),
      'Content-Type': 'application/json',
    },
    body: {
      messaging_product: 'whatsapp',
      to: phone,
      type: 'text',
      text: { body: full },
    },
  });
}

const sent = [];
const stages = ['properties', 'urgent', 'social', 'comparison', 'breakup'];

for (const key of stages) {
  const text = await claudeText.call(this, stagePrompt(key));
  await sendWhatsApp.call(this, text);
  sent.push(key);
  await sleep(18000);
}

return [{ json: { ok: true, phone, sent, marker: '""" + MARKER + r"""' } }];
"""


def patch_demo_followup_stages(w: dict) -> dict:
    if any(n.get("name") == "Webhook - Demo Followup Stages" for n in w.get("nodes", [])):
        for n in w.get("nodes", []):
            if n.get("name") == "Code - Demo Send All Stages":
                n.setdefault("parameters", {})["jsCode"] = SEND_ALL_STAGES_JS
        return w

    wh_id = str(uuid.uuid4())
    resp_id = str(uuid.uuid4())
    code_id = str(uuid.uuid4())
    note_id = str(uuid.uuid4())

    w.setdefault("nodes", []).extend(
        [
            {
                "parameters": {
                    "httpMethod": "POST",
                    "path": "demo-followup-stages",
                    "responseMode": "responseNode",
                    "options": {},
                },
                "id": wh_id,
                "name": "Webhook - Demo Followup Stages",
                "type": "n8n-nodes-base.webhook",
                "typeVersion": 2,
                "position": [1200, 7200],
                "webhookId": str(uuid.uuid4()),
            },
            {
                "parameters": {
                    "respondWith": "json",
                    "responseBody": "={{ { \"ok\": true, \"message\": \"Demo follow-up sequence started. Check WhatsApp in ~2 minutes.\", \"phone\": $json.body?.phone || \"6265447844\" } }}",
                    "options": {},
                },
                "id": resp_id,
                "name": "Respond Demo Followup OK",
                "type": "n8n-nodes-base.respondToWebhook",
                "typeVersion": 1.1,
                "position": [1440, 7120],
            },
            {
                "parameters": {"jsCode": SEND_ALL_STAGES_JS},
                "id": code_id,
                "name": "Code - Demo Send All Stages",
                "type": "n8n-nodes-base.code",
                "typeVersion": 2,
                "position": [1440, 7280],
            },
            {
                "parameters": {
                    "content": f"⚠️ TEMP DEMO ONLY\n{MARKER}\n\nPOST /webhook/demo-followup-stages\n{{\"phone\":\"6265447844\"}}\n\nSends 5 WhatsApp follow-ups (incl. comparison on WA) ~18s apart. Plain messages only.",
                    "height": 220,
                    "width": 420,
                },
                "id": note_id,
                "name": "Sticky - Demo Followup Stages",
                "type": "n8n-nodes-base.stickyNote",
                "typeVersion": 1,
                "position": [1160, 6960],
            },
        ]
    )

    con = w.setdefault("connections", {})
    con["Webhook - Demo Followup Stages"] = {
        "main": [
            [
                {"node": "Respond Demo Followup OK", "type": "main", "index": 0},
                {"node": "Code - Demo Send All Stages", "type": "main", "index": 0},
            ]
        ]
    }
    return w


def main() -> None:
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    patch_demo_followup_stages(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
