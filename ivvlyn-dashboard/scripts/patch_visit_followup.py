#!/usr/bin/env python3
"""Sync next_follow_up on visit booking + webhook for manual/demo visit actions (no-show, reschedule, complete)."""

from __future__ import annotations

import importlib.util
import json
import re
import uuid
from pathlib import Path

_vspec = importlib.util.spec_from_file_location(
    "vaani_voice_js", Path(__file__).resolve().parent / "vaani_voice_js.py"
)
_vmod = importlib.util.module_from_spec(_vspec)
assert _vspec.loader is not None
_vspec.loader.exec_module(_vmod)

_tpl_spec = importlib.util.spec_from_file_location(
    "patch_whatsapp_templates", Path(__file__).resolve().parent / "patch_whatsapp_templates.py"
)
_tpl_mod = importlib.util.module_from_spec(_tpl_spec)
assert _tpl_spec.loader is not None
_tpl_spec.loader.exec_module(_tpl_mod)
WA_HELPERS_JS = _tpl_mod.WA_HELPERS_JS
CODE_WA_HELPERS_JS = re.sub(r"\$\$(\d)", r"$\1", WA_HELPERS_JS)

MARKER = "[ivvlyn] visit followup v1"
WEBHOOK_NAME = "Webhook - Visit Action"
PROCESS_NAME = "Process Visit Action"

# Shared schedule parser — IST wall clock → UTC ISO (same rules as site visit upsert)
PARSE_SCHEDULE_JS = """
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const IST_TZ = 'Asia/Kolkata';
function istDateParts(d) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: IST_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  return {
    y: Number(p.find((x) => x.type === 'year').value),
    mo: Number(p.find((x) => x.type === 'month').value),
    day: Number(p.find((x) => x.type === 'day').value),
  };
}
function istWeekday(d) {
  const w = new Intl.DateTimeFormat('en-US', { timeZone: IST_TZ, weekday: 'short' }).format(d);
  return ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 })[w.slice(0, 3)] ?? 0;
}
function istAddDays(y, mo, day, add) {
  const ms = Date.UTC(y, mo - 1, day + add, 12, 0, 0);
  return istDateParts(new Date(ms));
}
function istWallToUtcIso(y, mo, day, h24, mi) {
  return new Date(Date.UTC(y, mo - 1, day, h24, mi, 0, 0) - IST_OFFSET_MS).toISOString();
}
function istNowTime(d) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: IST_TZ, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  return {
    h: Number(p.find((x) => x.type === 'hour').value),
    m: Number(p.find((x) => x.type === 'minute').value),
  };
}
function parseVisitSchedule(st) {
  const days = { sunday:0, monday:1, tuesday:2, wednesday:3, thursday:4, friday:5, saturday:6,
    somwar:1, mangalwar:2, budhwar:3, guruwar:4, brihaspativar:4, shukrwar:5, shanivar:6, ravivar:0 };
  function parseHour(text) {
    const t = String(text || '').toLowerCase();
    const b = t.match(/(\\d{1,2})(?::(\\d{2}))?\\s*(?:baje|bje|baj)/);
    if (b) {
      let h = parseInt(b[1], 10);
      const min = b[2] ? parseInt(b[2], 10) : 0;
      const afternoon = /\\b(din\\s*me|dopahar|afternoon|shaam|sham|evening)\\b/.test(t);
      if (afternoon && h >= 1 && h <= 11) h += 12;
      if (h >= 1 && h <= 7 && !/\\b(subah|morning)\\b/.test(t)) h += 12;
      return { h, m: min };
    }
    const c = t.match(/(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)/);
    if (c) {
      let h = parseInt(c[1], 10);
      const min = c[2] ? parseInt(c[2], 10) : 0;
      if (c[3] === 'pm' && h < 12) h += 12;
      if (c[3] === 'am' && h === 12) h = 0;
      return { h, m: min };
    }
    return null;
  }
  function parseDow(text) {
    const t = String(text || '').toLowerCase();
    for (const k in days) { if (new RegExp('\\\\b' + k + '\\\\b', 'i').test(t)) return days[k]; }
    return null;
  }
  const blob = String(st.message_body || st.message || st.message_text || '').trim();
  const blobLow = blob.toLowerCase();
  const dow = parseDow(blob);
  const hm = parseHour(blob);
  const hasRelative = /\\b(tomorrow|today|kal|parso)\\b/.test(blobLow);
  if (dow == null && !hm && !hasRelative) return null;
  const anchor = new Date();
  let { y, mo, day } = istDateParts(anchor);
  if (/\\btomorrow\\b|\\bkal\\b/.test(blobLow)) {
    ({ y, mo, day } = istAddDays(y, mo, day, 1));
  } else if (/\\bparso\\b/.test(blobLow)) {
    ({ y, mo, day } = istAddDays(y, mo, day, 2));
  } else if (dow != null) {
    const cur = istWeekday(anchor);
    let delta = (dow - cur + 7) % 7;
    if (delta === 0 && hm) {
      const now = istNowTime(anchor);
      const nowM = now.h * 60 + now.m;
      const slotM = hm.h * 60 + hm.m;
      if (slotM <= nowM) delta = 7;
    }
    if (delta === 0 && !hm) delta = 7;
    ({ y, mo, day } = istAddDays(y, mo, day, delta));
  }
  const h24 = hm ? hm.h : 11;
  const mi = hm ? hm.m : 0;
  return istWallToUtcIso(y, mo, day, h24, mi);
}
"""

UPDATE_LEAD_ENHANCED_BODY = (
    "={{ (() => {"
    + PARSE_SCHEDULE_JS
    + "  const st = $('Stage Calculator').item.json || {};"
    "  const nextStage = String(st.next_stage || '');"
    "  let nextFollowUp = null;"
    "  if (nextStage === 'site_visit_booked') {"
    "    nextFollowUp = parseVisitSchedule(st) || null;"
    "  }"
    "  const patch = {"
    "    score: st.new_score,"
    "    status: st.new_status,"
    "    stage: st.next_stage,"
    "    dnd: st.dnd || false,"
    "    blocked: st.blocked || false,"
    "    follow_up_paused: st.follow_up_paused || false,"
    "    last_reply_at: $now.toISO(),"
    "    preferred_language: st.preferred_language || 'en',"
    "    brochure_sent: st.brochure_sent || false,"
    "    alternate_brochure_sent: st.alternate_brochure_sent || false,"
    "    ad_project: st.ad_project || '',"
    "    source: st.source || 'whatsapp'"
    "  };"
    "  if (nextFollowUp) patch.next_follow_up = nextFollowUp;"
    "  return patch;"
    "})() }}"
)

PROCESS_VISIT_ACTION_JS = (
    f"// {MARKER}\n"
    + CODE_WA_HELPERS_JS
    + r"""
const body = $('"""
    + WEBHOOK_NAME
    + r"""').first().json.body || {};
const action = String(body.action || '').toLowerCase();
const visitId = String(body.visit_id || '').trim();
const leadKey = String(body.lead_id || '').trim();
const sendMessage = body.send_message !== false;

const supabaseUrl = String($env.SUPABASE_URL || '').replace(/\/$/, '');
const supabaseKey = $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !supabaseKey) throw new Error('visit_action_missing_supabase');

async function http(opts) {
  return await this.helpers.httpRequest({ ...opts, json: true });
}

const hdr = { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}`, 'Content-Type': 'application/json' };

let visit = null;
if (visitId) {
  const rows = await http.call(this, {
    method: 'GET',
    url: `${supabaseUrl}/rest/v1/site_visits?id=eq.${encodeURIComponent(visitId)}&select=*&limit=1`,
    headers: hdr,
  });
  visit = Array.isArray(rows) ? rows[0] : rows;
}
if (!visit && leadKey) {
  const rows = await http.call(this, {
    method: 'GET',
    url: `${supabaseUrl}/rest/v1/site_visits?lead_id=eq.${encodeURIComponent(leadKey)}&status=in.(confirmed,scheduled)&order=scheduled_at.desc&limit=1&select=*`,
    headers: hdr,
  });
  visit = Array.isArray(rows) ? rows[0] : null;
}
if (!visit) throw new Error('visit_not_found');

const lid = String(visit.lead_id || leadKey || '').trim();
if (!lid) throw new Error('visit_missing_lead_id');

const leadRows = await http.call(this, {
  method: 'GET',
  url: `${supabaseUrl}/rest/v1/leads?lead_id=eq.${encodeURIComponent(lid)}&select=*&limit=1`,
  headers: hdr,
});
const lead = Array.isArray(leadRows) ? (leadRows[0] || {}) : (leadRows || {});
if (!lead.lead_id) throw new Error('lead_not_found');

const clientRows = await http.call(this, {
  method: 'GET',
  url: `${supabaseUrl}/rest/v1/clients?id=eq.${visit.client_id || lead.client_id}&limit=1&select=*`,
  headers: hdr,
});
const client = Array.isArray(clientRows) ? (clientRows[0] || {}) : (clientRows || {});

const waPhoneId = String(client.whatsapp_phone_id || $env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim();
const waToken = String(client.whatsapp_access_token || $env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim();
const interaktKey = String($env.INTERAKT_API_KEY || '').trim();
const useInterakt = !!interaktKey && String($env.MESSAGING_PROVIDER || 'auto').toLowerCase() !== 'meta';

function phoneTo() {
  let to = String(lead.phone || '').replace(/\D/g, '');
  if (to.length === 10) to = '91' + to;
  return to;
}

async function claudeText(userPrompt) {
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
      max_tokens: 600,
      system: String(client.system_prompt || ''),
      messages: [{ role: 'user', content: userPrompt }],
    },
  });
  const text = String(res?.content?.[0]?.text || '').trim();
  if (!text) throw new Error('claude_empty');
  return polishVaaniMessage(text, lead.name);
}

async function sendWaText(msg) {
  const to = phoneTo();
  if (!to) throw new Error('missing_phone');
  if (useInterakt) {
    return await http.call(this, {
      method: 'POST',
      url: 'https://api.interakt.ai/v1/public/message/',
      headers: { Authorization: `Basic ${interaktKey}`, 'Content-Type': 'application/json' },
      body: ivvInteraktText(to, msg),
    });
  }
  if (!waToken || !waPhoneId) throw new Error('missing_wa_creds');
  return await http.call(this, {
    method: 'POST',
    url: `https://graph.facebook.com/v18.0/${waPhoneId}/messages`,
    headers: { Authorization: `Bearer ${waToken}`, 'Content-Type': 'application/json' },
    body: ivvMetaText(to, msg),
  });
}

async function sendNoShowTemplate() {
  const to = phoneTo();
  if (!to) throw new Error('missing_phone');
  const params = [
    toDisplayFirstName(lead.name) || 'there',
    String(visit.project_name || lead.primary_project_name || lead.property_interest || 'the property'),
  ];
  const tplName = ivvTplEnv('SSP_WA_TPL_VISIT_NO_SHOW', 'ssp_visit_no_show');
  const tplLang = ivvTplEnv('SSP_WA_TEMPLATE_LANG', 'en');
  if (useInterakt) {
    return await http.call(this, {
      method: 'POST',
      url: 'https://api.interakt.ai/v1/public/message/',
      headers: { Authorization: `Basic ${interaktKey}`, 'Content-Type': 'application/json' },
      body: ivvInteraktTemplate(to, tplName, tplLang, params),
    });
  }
  return await http.call(this, {
    method: 'POST',
    url: `https://graph.facebook.com/v18.0/${waPhoneId}/messages`,
    headers: { Authorization: `Bearer ${waToken}`, 'Content-Type': 'application/json' },
    body: ivvMetaTemplate(to, tplName, tplLang, params),
  });
}

async function logOutbound(text) {
  if (!lead.id) return;
  await http.call(this, {
    method: 'POST',
    url: `${supabaseUrl}/rest/v1/messages`,
    headers: { ...hdr, Prefer: 'return=minimal' },
    body: {
      lead_id: lead.id,
      channel: 'whatsapp',
      sender_type: 'vaani_ai',
      message_body: text,
      direction: 'outbound',
      created_at: new Date().toISOString(),
    },
  });
}

const project = String(visit.project_name || lead.primary_project_name || lead.property_interest || 'the property');
let waSent = false;
let waBody = '';

if (action === 'no_show' || action === 'demo_no_show') {
  await http.call(this, {
    method: 'PATCH',
    url: `${supabaseUrl}/rest/v1/site_visits?id=eq.${encodeURIComponent(visit.id)}`,
    headers: hdr,
    body: { status: 'no_show', no_show_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  });
  await http.call(this, {
    method: 'PATCH',
    url: `${supabaseUrl}/rest/v1/leads?lead_id=eq.${encodeURIComponent(lid)}`,
    headers: hdr,
    body: { stage: 'site_visit_no_show', follow_up_step: 1, last_contact_at: new Date().toISOString() },
  });
  if (sendMessage && (action === 'demo_no_show' || !visit.no_show_message_sent)) {
    const open = ivvSessionOpen(lead);
    if (open) {
      waBody = await claudeText.call(this,
        `Write empathetic WhatsApp to ${lead.name || 'the lead'} who missed property visit today for ${project}. Understanding tone, zero pressure, offer reschedule. Under 80 words. 2-3 emojis. Return ONLY message.`
      );
      await sendWaText.call(this, waBody);
    } else {
      await sendNoShowTemplate.call(this);
      waBody = `[template ${ivvTplEnv('SSP_WA_TPL_VISIT_NO_SHOW', 'ssp_visit_no_show')}]`;
    }
    await http.call(this, {
      method: 'PATCH',
      url: `${supabaseUrl}/rest/v1/site_visits?id=eq.${encodeURIComponent(visit.id)}`,
      headers: hdr,
      body: { no_show_message_sent: true, updated_at: new Date().toISOString() },
    });
    if (waBody && !waBody.startsWith('[template')) await logOutbound.call(this, waBody);
    waSent = true;
  }
} else if (action === 'reschedule') {
  const newAt = String(body.scheduled_at || '').trim();
  if (!newAt) throw new Error('scheduled_at_required');
  const count = Number(visit.reschedule_count || 0) + 1;
  const prevAt = String(visit.scheduled_at || '').trim();
  let history = Array.isArray(visit.reschedule_history) ? visit.reschedule_history.slice() : [];
  if (prevAt && prevAt !== newAt) {
    const dup = history.some((h) => h && h.to === newAt && h.from === prevAt);
    if (!dup) {
      history.push({
        from: prevAt,
        to: newAt,
        at: new Date().toISOString(),
        source: String(body.source || 'vaani'),
      });
    }
  }
  await http.call(this, {
    method: 'PATCH',
    url: `${supabaseUrl}/rest/v1/site_visits?id=eq.${encodeURIComponent(visit.id)}`,
    headers: hdr,
    body: {
      status: 'confirmed',
      scheduled_at: newAt,
      rescheduled_at: new Date().toISOString(),
      reschedule_count: count,
      reschedule_history: history,
      no_show_message_sent: false,
      updated_at: new Date().toISOString(),
    },
  });
  await http.call(this, {
    method: 'PATCH',
    url: `${supabaseUrl}/rest/v1/leads?lead_id=eq.${encodeURIComponent(lid)}`,
    headers: hdr,
    body: { stage: 'site_visit_booked', next_follow_up: newAt, last_contact_at: new Date().toISOString() },
  });
  if (sendMessage) {
    const slotIst = ivvFormatIst(newAt);
    waBody = await claudeText.call(this,
      `Write WhatsApp confirming rescheduled site visit for ${lead.name || 'the lead'} at ${project}. New time: ${slotIst}. Use this exact date and time in the message (India Standard Time). Do not convert timezones. Warm, brief, under 70 words. Return ONLY message.`
    );
    await sendWaText.call(this, waBody);
    await logOutbound.call(this, waBody);
    waSent = true;
  }
} else if (action === 'complete') {
  await http.call(this, {
    method: 'PATCH',
    url: `${supabaseUrl}/rest/v1/site_visits?id=eq.${encodeURIComponent(visit.id)}`,
    headers: hdr,
    body: { status: 'completed', completed_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  });
  await http.call(this, {
    method: 'PATCH',
    url: `${supabaseUrl}/rest/v1/leads?lead_id=eq.${encodeURIComponent(lid)}`,
    headers: hdr,
    body: { stage: 'site_visit_completed', last_contact_at: new Date().toISOString() },
  });
} else {
  throw new Error('unknown_action:' + action);
}

return [{ json: { ok: true, action, visit_id: visit.id, lead_id: lid, message_sent: waSent, message_preview: waBody.slice(0, 120) } }];
"""
)


def patch_update_lead_enhanced(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Update Lead - Enhanced":
            continue
        n.setdefault("parameters", {})["jsonBody"] = UPDATE_LEAD_ENHANCED_BODY
        return
    raise SystemExit("Update Lead - Enhanced node not found")


def patch_visit_action_webhook(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") == PROCESS_NAME:
            n.setdefault("parameters", {})["jsCode"] = PROCESS_VISIT_ACTION_JS
            n["onError"] = "continueRegularOutput"
            return

    pos = [1200, 4800]
    for n in w.get("nodes", []):
        if n.get("name") == WEBHOOK_NAME:
            n.setdefault("parameters", {})["jsCode"] = PROCESS_VISIT_ACTION_JS
            return

    w.setdefault("nodes", []).extend([
        {
            "parameters": {
                "httpMethod": "POST",
                "path": "visit-action",
                "options": {},
            },
            "id": str(uuid.uuid4()),
            "name": WEBHOOK_NAME,
            "type": "n8n-nodes-base.webhook",
            "typeVersion": 2.1,
            "position": pos,
            "webhookId": str(uuid.uuid4()),
        },
        {
            "parameters": {"jsCode": PROCESS_VISIT_ACTION_JS},
            "id": str(uuid.uuid4()),
            "name": PROCESS_NAME,
            "type": "n8n-nodes-base.code",
            "typeVersion": 2,
            "position": [pos[0] + 280, pos[1]],
            "onError": "continueRegularOutput",
        },
    ])
    con = w.setdefault("connections", {})
    con[WEBHOOK_NAME] = {"main": [[{"node": PROCESS_NAME, "type": "main", "index": 0}]]}


def patch_mark_visit_no_show_trigger(w: dict) -> None:
    """After salesperson marks no-show, fire visit-action webhook logic via inline HTTP."""
    trigger_name = "Trigger No Show Message"
    for n in w.get("nodes", []):
        if n.get("name") == trigger_name:
            return

    js = (
        f"// {MARKER}\n"
        "const ev = $input.first().json || {};\n"
        "const sp = String(ev.salesperson_phone_raw || '').replace(/\\D/g, '');\n"
        "const base = String($env.N8N_WEBHOOK_BASE || $env.N8N_BASE_URL || 'https://n8n.ivvlin.com').replace(/\\/$/, '');\n"
        "const url = base + '/webhook/visit-action';\n"
        "const rows = await this.helpers.httpRequest({\n"
        "  method: 'GET',\n"
        f"  url: String($env.SUPABASE_URL).replace(/\\/$/, '') + '/rest/v1/site_visits?salesperson_phone=eq.' + encodeURIComponent(sp) + '&status=eq.confirmed&order=scheduled_at.desc&limit=1&select=id,lead_id',\n"
        "  headers: { apikey: $env.SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + $env.SUPABASE_SERVICE_KEY },\n"
        "  json: true,\n"
        "});\n"
        "const visit = Array.isArray(rows) ? rows[0] : null;\n"
        "if (!visit || !visit.id) return [{ json: { skipped: true, reason: 'no_confirmed_visit' } }];\n"
        "const out = await this.helpers.httpRequest({\n"
        "  method: 'POST', url, headers: { 'Content-Type': 'application/json' },\n"
        "  body: { action: 'no_show', visit_id: visit.id, lead_id: visit.lead_id, send_message: true },\n"
        "  json: true,\n"
        "});\n"
        "return [{ json: { ...out, visit_id: visit.id } }];\n"
    )

    pos = [1120, 6576]
    for n in w.get("nodes", []):
        if n.get("name") == "Mark Visit No Show":
            pos = [n.get("position", [896, 6576])[0] + 224, n.get("position", [896, 6576])[1]]
            break

    w.setdefault("nodes", []).append({
        "parameters": {"jsCode": js},
        "id": str(uuid.uuid4()),
        "name": trigger_name,
        "type": "n8n-nodes-base.code",
        "typeVersion": 2,
        "position": pos,
        "onError": "continueRegularOutput",
    })
    con = w.setdefault("connections", {})
    con["Mark Visit No Show"] = {"main": [[{"node": trigger_name, "type": "main", "index": 0}]]}


def patch_update_lead_no_show_node(w: dict) -> None:
    old = '"stage": "no_show"'
    new = '"stage": "site_visit_no_show"'
    for n in w.get("nodes", []):
        if n.get("name") != "Update Lead - No Show":
            continue
        jb = n.get("parameters", {}).get("jsonBody") or ""
        if "site_visit_no_show" in jb:
            return
        if old in jb:
            n.setdefault("parameters", {})["jsonBody"] = jb.replace(old, new)
        return


def patch_visit_followup(w: dict) -> dict:
    patch_update_lead_enhanced(w)
    patch_update_lead_no_show_node(w)
    patch_visit_action_webhook(w)
    patch_mark_visit_no_show_trigger(w)
    return w


if __name__ == "__main__":
    import sys

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    wf = json.loads(path.read_text(encoding="utf-8"))
    patch_visit_followup(wf)
    sys.stdout.write(json.dumps(wf))
