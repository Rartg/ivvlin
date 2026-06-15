#!/usr/bin/env python3
"""Fix site_visits insert: real scheduled_at + project_name from chat context."""

from __future__ import annotations

MARKER = "[ivvlyn] site visit scheduled_at v1"

CREATE_SITE_VISIT_BODY = (
    "={{ (() => {"
    "  const cj = $('Fetch Client Config 1').first().json;"
    "  const c = Array.isArray(cj) ? (cj[0] || {}) : (cj || {});"
    "  const st = $('Stage Calculator').item.json || {};"
    "  let enrich = {};"
    "  try { enrich = $('Enrich Reply Salesperson').first().json || {}; } catch (e) {}"
    "  let bm = {};"
    "  try { bm = $('Budget Matcher').first().json || {}; } catch (e) {}"
    "  const days = { sunday:0, monday:1, tuesday:2, wednesday:3, thursday:4, friday:5, saturday:6, "
    "somwar:1, mangalwar:2, budhwar:3, guruwar:4, brihaspativar:4, shukrwar:5, shanivar:6, ravivar:0 };"
    "  function pickProject() {"
    "    const direct = String("
    "      st.primary_project_name || st.ad_project || st.property_interest ||"
    "      bm.primary_project?.display_name || bm.primary_project_name || ''"
    "    ).trim();"
    "    if (direct) return direct;"
    "    const blob = String(st.message_body || st.message || st.message_text || '').trim();"
    "    const m = blob.match(/interested in\\s+([^.!\\n?]{3,80})/i) ||"
    "      blob.match(/\\b(Singapore\\s+(?:One Street|Marina|Miracle|Oracle City|Oracle))\\b/i);"
    "    return m ? String(m[1] || m[0]).trim() : '';"
    "  }"
    "  function parseHour(text) {"
    "    const t = String(text || '').toLowerCase();"
    "    const b = t.match(/(\\d{1,2})(?::(\\d{2}))?\\s*(?:baje|bje|baj)/);"
    "    if (b) {"
    "      let h = parseInt(b[1], 10);"
    "      const min = b[2] ? parseInt(b[2], 10) : 0;"
    "      const afternoon = /\\b(din\\s*me|dopahar|afternoon|shaam|sham|evening)\\b/.test(t);"
    "      if (afternoon && h >= 1 && h <= 11) h += 12;"
    "      if (h >= 1 && h <= 7 && !/\\b(subah|morning)\\b/.test(t)) h += 12;"
    "      return { h: h, m: min };"
    "    }"
    "    const c = t.match(/(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)/);"
    "    if (c) {"
    "      let h = parseInt(c[1], 10);"
    "      const min = c[2] ? parseInt(c[2], 10) : 0;"
    "      if (c[3] === 'pm' && h < 12) h += 12;"
    "      if (c[3] === 'am' && h === 12) h = 0;"
    "      return { h: h, m: min };"
    "    }"
    "    return null;"
    "  }"
    "  function parseDow(text) {"
    "    const t = String(text || '').toLowerCase();"
    "    for (const k in days) { if (new RegExp('\\\\b' + k + '\\\\b', 'i').test(t)) return days[k]; }"
    "    return null;"
    "  }"
    "  function parseScheduledAt() {"
    "    const blob = String(st.message_body || st.message || st.message_text || '').trim();"
    "    const dow = parseDow(blob);"
    "    const hm = parseHour(blob);"
    "    if (dow == null && !hm) return null;"
    "    const d = new Date();"
    "    if (dow != null) {"
    "      let delta = (dow - d.getDay() + 7) % 7;"
    "      if (delta === 0 && hm) {"
    "        const nowM = d.getHours() * 60 + d.getMinutes();"
    "        const slotM = hm.h * 60 + hm.m;"
    "        if (slotM <= nowM) delta = 7;"
    "      }"
    "      if (delta === 0 && !hm) delta = 7;"
    "      d.setDate(d.getDate() + delta);"
    "    }"
    "    if (hm) d.setHours(hm.h, hm.m, 0, 0);"
    "    else d.setHours(11, 0, 0, 0);"
    "    return d.toISOString();"
    "  }"
    "  const scheduledAt = parseScheduledAt() || $now.toISO();"
    "  const project = pickProject();"
    "  function pickMapLink() {"
    "    const direct = String("
    "      st.primary_map_link || bm.primary_map_link || bm.primary_project?.map_link || ''"
    "    ).trim();"
    "    if (direct) return direct;"
    "    try {"
    "      const enriched = $('Enrich Lead Brochure URL').first().json || {};"
    "      const fromEnrich = String(enriched.primary_map_link || '').trim();"
    "      if (fromEnrich) return fromEnrich;"
    "    } catch (e) {}"
    "    return '';"
    "  }"
    "  const mapsLink = pickMapLink() || null;"
    "  return {"
    "    lead_id: st.lead_id || st.id,"
    "    client_id: c.id,"
    "    project_name: project,"
    "    scheduled_at: scheduledAt,"
    "    status: 'confirmed',"
    "    maps_link: mapsLink,"
    "    salesperson_phone: String(enrich.primary_salesperson_phone || st.primary_salesperson_phone || st.salesperson_phone || '').replace(/\\D/g, ''),"
    "    assigned_to: String(enrich.primary_salesperson_name || st.primary_salesperson_name || '').trim() || null,"
    "    assigned_phone: String(enrich.primary_salesperson_phone || st.primary_salesperson_phone || st.salesperson_phone || '').replace(/\\D/g, '') || null,"
    "    evening_reminder_sent: false,"
    "    morning_reminder_sent: false,"
    "    no_show_message_sent: false,"
    "    created_at: $now.toISO()"
    "  };"
    "})() }}"
)


def patch_site_visit_record(w: dict) -> dict:
    for n in w.get("nodes", []):
        if n.get("name") != "Create Site Visit Record":
            continue
        n.setdefault("parameters", {})["jsonBody"] = CREATE_SITE_VISIT_BODY
        return w
    raise SystemExit("Create Site Visit Record node not found")


if __name__ == "__main__":
    import json
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    wf = json.loads(path.read_text(encoding="utf-8"))
    patch_site_visit_record(wf)
    sys.stdout.write(json.dumps(wf))
