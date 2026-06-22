#!/usr/bin/env python3
"""Upsert site_visits on booking/reschedule — avoid duplicate rows per lead."""

from __future__ import annotations

MARKER = "[ivvlyn] site visit upsert v2"

VISIT_RECORD_GATE_JS = f"""
// {MARKER}
const st = $('Stage Calculator').item.json;
const nextStage = String(st.next_stage || '');
const shouldUpsertVisit = nextStage === 'site_visit_booked';
return [{{ json: {{ ...st, should_create_visit: shouldUpsertVisit }} }}];
"""

# Reuses schedule parsing from patch_site_visit_record.py; GET + PATCH or POST.
UPSERT_SITE_VISIT_JS = f"""
// {MARKER}
const cj = $('Fetch Client Config 1').first().json;
const c = Array.isArray(cj) ? (cj[0] || {{}}) : (cj || {{}});
const st = $('Stage Calculator').item.json || {{}};
let enrich = {{}};
try {{ enrich = $('Enrich Reply Salesperson').first().json || {{}}; }} catch (e) {{}}
let bm = {{}};
try {{ bm = $('Budget Matcher').first().json || {{}}; }} catch (e) {{}}

const days = {{
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  somwar: 1, mangalwar: 2, budhwar: 3, guruwar: 4, brihaspativar: 4, shukrwar: 5, shanivar: 6, ravivar: 0,
}};

function pickProject() {{
  const direct = String(
    st.primary_project_name || st.ad_project || st.property_interest ||
    bm.primary_project?.display_name || bm.primary_project_name || ''
  ).trim();
  if (direct) return direct;
  const blob = String(st.message_body || st.message || st.message_text || '').trim();
  const m = blob.match(/interested in\\s+([^.!\\n?]{{3,80}})/i) ||
    blob.match(/\\b(Singapore\\s+(?:One Street|Marina|Miracle|Oracle City|Oracle))\\b/i);
  return m ? String(m[1] || m[0]).trim() : '';
}}

function parseHour(text) {{
  const t = String(text || '').toLowerCase();
  const b = t.match(/(\\d{{1,2}})(?::(\\d{{2}}))?\\s*(?:baje|bje|baj)/);
  if (b) {{
    let h = parseInt(b[1], 10);
    const min = b[2] ? parseInt(b[2], 10) : 0;
    const afternoon = /\\b(din\\s*me|dopahar|afternoon|shaam|sham|evening)\\b/.test(t);
    if (afternoon && h >= 1 && h <= 11) h += 12;
    if (h >= 1 && h <= 7 && !/\\b(subah|morning)\\b/.test(t)) h += 12;
    return {{ h, m: min }};
  }}
  const c = t.match(/(\\d{{1,2}})(?::(\\d{{2}}))?\\s*(am|pm)/);
  if (c) {{
    let h = parseInt(c[1], 10);
    const min = c[2] ? parseInt(c[2], 10) : 0;
    if (c[3] === 'pm' && h < 12) h += 12;
    if (c[3] === 'am' && h === 12) h = 0;
    return {{ h, m: min }};
  }}
  return null;
}}

function parseDow(text) {{
  const t = String(text || '').toLowerCase();
  for (const k in days) {{
    if (new RegExp('\\\\b' + k + '\\\\b', 'i').test(t)) return days[k];
  }}
  return null;
}}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const IST_TZ = 'Asia/Kolkata';
function istDateParts(d) {{
  const p = new Intl.DateTimeFormat('en-CA', {{ timeZone: IST_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }}).formatToParts(d);
  return {{
    y: Number(p.find((x) => x.type === 'year').value),
    mo: Number(p.find((x) => x.type === 'month').value),
    day: Number(p.find((x) => x.type === 'day').value),
  }};
}}
function istWeekday(d) {{
  const w = new Intl.DateTimeFormat('en-US', {{ timeZone: IST_TZ, weekday: 'short' }}).format(d);
  return ({{ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }})[w.slice(0, 3)] ?? 0;
}}
function istAddDays(y, mo, day, add) {{
  const ms = Date.UTC(y, mo - 1, day + add, 12, 0, 0);
  return istDateParts(new Date(ms));
}}
function istWallToUtcIso(y, mo, day, h24, mi) {{
  return new Date(Date.UTC(y, mo - 1, day, h24, mi, 0, 0) - IST_OFFSET_MS).toISOString();
}}
function istNowTime(d) {{
  const p = new Intl.DateTimeFormat('en-GB', {{ timeZone: IST_TZ, hour: '2-digit', minute: '2-digit', hour12: false }}).formatToParts(d);
  return {{
    h: Number(p.find((x) => x.type === 'hour').value),
    m: Number(p.find((x) => x.type === 'minute').value),
  }};
}}

function parseScheduledAt() {{
  const blob = String(st.message_body || st.message || st.message_text || '').trim();
  const blobLow = blob.toLowerCase();
  const dow = parseDow(blob);
  const hm = parseHour(blob);
  const hasRelative = /\\b(tomorrow|today|kal|parso)\\b/.test(blobLow);
  if (dow == null && !hm && !hasRelative) return null;
  const anchor = new Date();
  let {{ y, mo, day }} = istDateParts(anchor);
  if (/\\btomorrow\\b|\\bkal\\b/.test(blobLow)) {{
    ({{ y, mo, day }} = istAddDays(y, mo, day, 1));
  }} else if (/\\bparso\\b/.test(blobLow)) {{
    ({{ y, mo, day }} = istAddDays(y, mo, day, 2));
  }} else if (dow != null) {{
    const cur = istWeekday(anchor);
    let delta = (dow - cur + 7) % 7;
    if (delta === 0 && hm) {{
      const now = istNowTime(anchor);
      const nowM = now.h * 60 + now.m;
      const slotM = hm.h * 60 + hm.m;
      if (slotM <= nowM) delta = 7;
    }}
    if (delta === 0 && !hm) delta = 7;
    ({{ y, mo, day }} = istAddDays(y, mo, day, delta));
  }}
  const h24 = hm ? hm.h : 11;
  const mi = hm ? hm.m : 0;
  return istWallToUtcIso(y, mo, day, h24, mi);
}}

function pickMapLink() {{
  const direct = String(
    st.primary_map_link || bm.primary_map_link || bm.primary_project?.map_link || ''
  ).trim();
  if (direct) return direct;
  try {{
    const enriched = $('Enrich Lead Brochure URL').first().json || {{}};
    const fromEnrich = String(enriched.primary_map_link || '').trim();
    if (fromEnrich) return fromEnrich;
  }} catch (e) {{}}
  return '';
}}

const leadKey = String(st.lead_id || st.id || '').trim();
if (!leadKey) throw new Error('site_visit_missing_lead_id');

const supabaseUrl = String($env.SUPABASE_URL || '').replace(/\\/$/, '');
const supabaseKey = $env.SUPABASE_SERVICE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !supabaseKey) throw new Error('site_visit_missing_supabase');

const hdr = {{
  apikey: supabaseKey,
  Authorization: 'Bearer ' + supabaseKey,
  'Content-Type': 'application/json',
  Prefer: 'return=representation',
}};

async function http(opts) {{
  return await this.helpers.httpRequest({{ ...opts, json: true }});
}}

const activeStatuses = 'confirmed,booked,scheduled,reminded,rescheduled';
const existingRows = await http.call(this, {{
  method: 'GET',
  url: `${{supabaseUrl}}/rest/v1/site_visits?lead_id=eq.${{encodeURIComponent(leadKey)}}&status=in.(${{activeStatuses}})&order=created_at.desc&limit=5&select=*`,
  headers: hdr,
}});
const existing = Array.isArray(existingRows) ? existingRows[0] : null;
const wasBooked = String(st.stage || '').toLowerCase() === 'site_visit_booked';

const parsedSchedule = parseScheduledAt();
const scheduledAt =
  parsedSchedule ||
  String(existing?.scheduled_at || '').trim() ||
  new Date().toISOString();
const project = pickProject();
const mapsLink = pickMapLink() || null;
const salespersonPhone = String(
  enrich.primary_salesperson_phone || st.primary_salesperson_phone || st.salesperson_phone || ''
).replace(/\\D/g, '');
const assignedTo = String(enrich.primary_salesperson_name || st.primary_salesperson_name || '').trim() || null;
const assignedPhone = String(
  enrich.primary_salesperson_phone || st.primary_salesperson_phone || st.salesperson_phone || ''
).replace(/\\D/g, '') || null;

let visit;
if (existing && existing.id) {{
  const prevAt = String(existing.scheduled_at || '').trim();
  const count = Number(existing.reschedule_count || 0);
  let history = Array.isArray(existing.reschedule_history) ? existing.reschedule_history.slice() : [];
  const isReschedule = wasBooked && prevAt && prevAt !== scheduledAt;
  if (isReschedule) {{
    const dup = history.some((h) => h && h.to === scheduledAt && h.from === prevAt);
    if (!dup) {{
      history.push({{
        from: prevAt,
        to: scheduledAt,
        at: new Date().toISOString(),
        source: 'vaani',
      }});
    }}
  }}
  const patchBody = {{
    status: 'confirmed',
    scheduled_at: scheduledAt,
    project_name: project || existing.project_name || null,
    maps_link: mapsLink || existing.maps_link || null,
    salesperson_phone: salespersonPhone || existing.salesperson_phone || null,
    assigned_to: assignedTo || existing.assigned_to || null,
    assigned_phone: assignedPhone || existing.assigned_phone || null,
    updated_at: new Date().toISOString(),
  }};
  if (isReschedule) {{
    patchBody.rescheduled_at = new Date().toISOString();
    patchBody.reschedule_count = count + 1;
    patchBody.reschedule_history = history;
    patchBody.reminder_24hr_sent = false;
    patchBody.reminder_2hr_sent = false;
    patchBody.no_show_message_sent = false;
  }}
  const rows = await http.call(this, {{
    method: 'PATCH',
    url: `${{supabaseUrl}}/rest/v1/site_visits?id=eq.${{encodeURIComponent(existing.id)}}`,
    headers: hdr,
    body: patchBody,
  }});
  visit = Array.isArray(rows) ? rows[0] : rows;

  // Cancel any other active rows for this lead (legacy duplicate inserts).
  const extras = (Array.isArray(existingRows) ? existingRows : []).filter((r) => r && r.id && r.id !== existing.id);
  for (const extra of extras) {{
    await http.call(this, {{
      method: 'PATCH',
      url: `${{supabaseUrl}}/rest/v1/site_visits?id=eq.${{encodeURIComponent(extra.id)}}`,
      headers: {{ ...hdr, Prefer: 'return=minimal' }},
      body: {{ status: 'cancelled', updated_at: new Date().toISOString() }},
    }});
  }}
}} else {{
  const rows = await http.call(this, {{
    method: 'POST',
    url: `${{supabaseUrl}}/rest/v1/site_visits`,
    headers: hdr,
    body: {{
      lead_id: leadKey,
      client_id: c.id,
      project_name: project,
      scheduled_at: scheduledAt,
      status: 'confirmed',
      maps_link: mapsLink,
      salesperson_phone: salespersonPhone,
      assigned_to: assignedTo,
      assigned_phone: assignedPhone,
      reminder_24hr_sent: false,
      reminder_2hr_sent: false,
      no_show_message_sent: false,
      created_at: new Date().toISOString(),
    }},
  }});
  visit = Array.isArray(rows) ? rows[0] : rows;
}}

return [{{ json: visit || {{ ok: true, lead_id: leadKey, scheduled_at: scheduledAt }} }}];
"""


def _node_by_name(w: dict, name: str) -> dict | None:
    for n in w.get("nodes", []):
        if n.get("name") == name:
            return n
    return None


def patch_visit_record_gate(w: dict) -> None:
    n = _node_by_name(w, "Visit Record Gate")
    if not n:
        return
    n.setdefault("parameters", {})["jsCode"] = VISIT_RECORD_GATE_JS


def patch_create_site_visit_upsert(w: dict) -> None:
    n = _node_by_name(w, "Create Site Visit Record")
    if not n:
        raise SystemExit("Create Site Visit Record node not found")
    if MARKER in (n.get("parameters") or {}).get("jsCode", ""):
        # v2: keep existing scheduled_at when message has no parseable slot
        if "site visit upsert v2" in (n.get("parameters") or {}).get("jsCode", ""):
            return
        n["parameters"] = {"jsCode": UPSERT_SITE_VISIT_JS}
        return
    n["type"] = "n8n-nodes-base.code"
    n["typeVersion"] = 2
    n["parameters"] = {"jsCode": UPSERT_SITE_VISIT_JS}
    n["onError"] = "continueRegularOutput"


def patch_site_visit_upsert(w: dict) -> dict:
    patch_visit_record_gate(w)
    patch_create_site_visit_upsert(w)
    return w


if __name__ == "__main__":
    import json
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    wf = json.loads(path.read_text(encoding="utf-8"))
    patch_site_visit_upsert(wf)
    sys.stdout.write(json.dumps(wf))
