#!/usr/bin/env python3
"""
Restore natural Vaani replies + fix brochure blocking WhatsApp text:

- Parse Enhanced Reply: minimal (pass Claude through).
- Claude - Enhanced Vaani Reply: system = clients.system_prompt + output/continuity guard (no hardcoded
  \"WhatsApp reply mode\" intro block); messages = thread + CRM (Team: counted as assistant). Patches
  top-level nodes and activeVersion.nodes on export.
- Connections (critical):
    - Rule-Based Scoring → Format Thread for Claude ONLY (AI runs first; brochure must not gate Claude).
    - Send Enhanced WA Reply → Log Outbound Message ONLY (brochure chain is not wired after send — avoids OOM /
      Graph errors on brochure marking the whole execution crashed during client demos).
    - Send Brochure / Skip Brochure → No Operation (must never feed Format Thread).
- Fetch Projects Brochure URL patch (client_id from Rule-Based Scoring) still applies if you manually re-attach
  brochure after Send WA in the n8n UI.
- All brochure-titled nodes: onError continueRegularOutput (safe if you re-enable the branch).

Requires: /tmp/wf-live.json (curl workflow export) OR pass path as argv[1].
Writes slim JSON for n8n PUT to stdout → use with curl.

Usage:
  cd ivvlyn-dashboard && source .env.local && \\
  curl -sS -H \"X-N8N-API-KEY: $N8N_API_KEY\" \"$N8N_BASE_URL/api/v1/workflows/$N8N_WORKFLOW_ID\" -o /tmp/wf-live.json && \\
  python3 scripts/deploy-natural-vaani-reply.py /tmp/wf-live.json > /tmp/wf-slim-put.json && \\
  curl -X PUT -H \"X-N8N-API-KEY: $N8N_API_KEY\" -H \"Content-Type: application/json\" \\
    \"$N8N_BASE_URL/api/v1/workflows/$N8N_WORKFLOW_ID\" --data-binary @/tmp/wf-slim-put.json
"""

from __future__ import annotations

import importlib.util
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _vaani_voice_helpers_n8n() -> str:
    """Shared JS helpers for n8n ={{ }} expressions ($1 → $$1)."""
    spec = importlib.util.spec_from_file_location(
        "vaani_voice_js", ROOT / "scripts" / "vaani_voice_js.py"
    )
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return re.sub(r"\$(\d)", r"$$\1", mod.VAANI_VOICE_HELPERS_JS)


def _patch_intro_video_interakt(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_intro_video_interakt.py"
    spec = importlib.util.spec_from_file_location("patch_intro_video_interakt", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_intro_video_interakt.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_intro_video_interakt(w)


def _patch_persist_budget_enrich(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_persist_budget_enrich.py"
    spec = importlib.util.spec_from_file_location("patch_persist_budget_enrich", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_persist_budget_enrich.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_persist_budget_enrich(w)


def _patch_followup_whatsapp_only(w: dict) -> dict:
    """Follow-up: WhatsApp + Email only; email step also sends WA nudge."""
    path = ROOT / "scripts" / "patch_followup_whatsapp_only.py"
    spec = importlib.util.spec_from_file_location("patch_followup_whatsapp_only", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_followup_whatsapp_only.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_followup_whatsapp_only(w)


def _patch_demo_followup_stages(w: dict) -> dict:
    """Temporary demo webhook: send all follow-up stages in sequence."""
    path = ROOT / "scripts" / "patch_demo_followup_stages.py"
    spec = importlib.util.spec_from_file_location("patch_demo_followup_stages", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_demo_followup_stages.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_demo_followup_stages(w)


def _patch_ctwa_welcome_resend(w: dict) -> dict:
    """Existing non-vaani CTWA phones still get welcome resend; bypass duplicate gate."""
    path = ROOT / "scripts" / "patch_ctwa_welcome_resend.py"
    spec = importlib.util.spec_from_file_location("patch_ctwa_welcome_resend", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_ctwa_welcome_resend.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_ctwa_welcome_resend(w)


def _patch_vaani_engagement_gate(w: dict) -> dict:
    """CTWA allowlist + vaani_managed cohort; legacy inbound stays silent."""
    path = ROOT / "scripts" / "patch_vaani_engagement_gate.py"
    spec = importlib.util.spec_from_file_location("patch_vaani_engagement_gate", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_vaani_engagement_gate.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_vaani_engagement_gate(w)


def _patch_zoho_lead_sync(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_zoho_lead_sync.py"
    spec = importlib.util.spec_from_file_location("patch_zoho_lead_sync", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_zoho_lead_sync.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_zoho_lead_sync(w)


def _patch_interakt_integration(w: dict) -> dict:
    """Interakt inbound webhook + dual-provider outbound send (Graph or Interakt API)."""
    path = ROOT / "scripts" / "patch_interakt_integration.py"
    spec = importlib.util.spec_from_file_location("patch_interakt_integration", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_interakt_integration.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_interakt_integration(w)


def _patch_message_logging(w: dict) -> dict:
    """Log inbound + intro video to Supabase messages (full thread on dashboard)."""
    path = ROOT / "scripts" / "patch_message_logging.py"
    spec = importlib.util.spec_from_file_location("patch_message_logging", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_message_logging.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_message_logging(w)


def _patch_interakt_message_logging(w: dict) -> dict:
    """Log Interakt chatbot + customer webhooks to Supabase messages (full thread)."""
    path = ROOT / "scripts" / "patch_interakt_message_logging.py"
    spec = importlib.util.spec_from_file_location("patch_interakt_message_logging", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_interakt_message_logging.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_interakt_message_logging(w)


def _patch_site_visit_record(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_site_visit_record.py"
    spec = importlib.util.spec_from_file_location("patch_site_visit_record", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_site_visit_record.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_site_visit_record(w)


def _patch_site_visit_upsert(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_site_visit_upsert.py"
    spec = importlib.util.spec_from_file_location("patch_site_visit_upsert", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_site_visit_upsert.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_site_visit_upsert(w)


def _patch_visit_map_send(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_visit_map_send.py"
    spec = importlib.util.spec_from_file_location("patch_visit_map_send", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_visit_map_send.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_visit_map_send(w)


def _patch_visit_manager(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_visit_manager.py"
    spec = importlib.util.spec_from_file_location("patch_visit_manager", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_visit_manager.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_visit_manager(w)


def _patch_visit_followup(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_visit_followup.py"
    spec = importlib.util.spec_from_file_location("patch_visit_followup", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_visit_followup.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_visit_followup(w)


def _patch_sync_lead_score(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_sync_lead_score.py"
    spec = importlib.util.spec_from_file_location("patch_sync_lead_score", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_sync_lead_score.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_sync_lead_score(w)


def _patch_meta_webhook_verify(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_meta_webhook_verify.py"
    spec = importlib.util.spec_from_file_location("patch_meta_webhook_verify", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_meta_webhook_verify.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_meta_webhook_verify(w)


def _patch_welcome_first_touch(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_welcome_first_touch.py"
    spec = importlib.util.spec_from_file_location("patch_welcome_first_touch", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_welcome_first_touch.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_welcome_first_touch(w)


def _patch_whatsapp_templates(w: dict) -> dict:
    """Meta WhatsApp templates + 24h session window send logic."""
    path = ROOT / "scripts" / "patch_whatsapp_templates.py"
    spec = importlib.util.spec_from_file_location("patch_whatsapp_templates", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_whatsapp_templates.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_whatsapp_templates(w)


def _patch_ctwa_production(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_ctwa_production.py"
    spec = importlib.util.spec_from_file_location("patch_ctwa_production", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_ctwa_production.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_ctwa_production(w)


def _patch_location_request(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_location_request.py"
    spec = importlib.util.spec_from_file_location("patch_location_request", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_location_request.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_location_request(w)


def _patch_new_lead_salesperson_notify(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_new_lead_salesperson_notify.py"
    spec = importlib.util.spec_from_file_location("patch_new_lead_salesperson_notify", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_new_lead_salesperson_notify.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_new_lead_salesperson_notify(w)


def _patch_notify_graph_http(w: dict) -> dict:
    """Load sibling script — salesperson WhatsApp Graph nodes use live token + dynamic `to`."""
    path = ROOT / "scripts" / "patch_notify_graph_http.py"
    spec = importlib.util.spec_from_file_location("patch_notify_graph_http", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_notify_graph_http.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_notify_http_nodes(w)

SYSTEM_EXPR = """={{ (() => {
  const cj = $('Fetch Client Config 1').first().json;
  const c = Array.isArray(cj) ? (cj[0] || {}) : (cj || {});
  const base = String(c.system_prompt || '').trim();
  const guard =
    '\\n\\n---\\nOutput contract (non-negotiable): Your entire reply must be ONLY the WhatsApp text the customer reads. ' +
    'Never output planning, analysis, reasoning, strategy, or meta lines (e.g. lines about what you need to do, qualifying questions, or phrases like Got it / Let me / I should). ' +
    'Do not narrate your approach—write the single message to send, nothing before or after it.' +
    '\\nContinuity: If the conversation already includes your earlier messages (same chat), do not re-introduce yourself, your name, or the project tagline again—continue from the latest customer turn unless they explicitly ask who you are. ' +
    'Never repeat the full opening pitch (Hi + I am Vaani from + project tagline + brochure line) on later turns. ' +
    'If the CRM snapshot in the user message shows stage is not \"new\" and/or brochure was already sent, treat this as an ongoing lead—do not deliver the long first-contact intro even if the pasted thread looks short.' +
    '\\nSalesperson contact: When confirming a site visit, ALWAYS include the salesperson FULL NAME from CRM snapshot '
    '(Salesperson name field) plus their phone (format +91 XXXXX XXXXX). Example: Hamare team member Sunita aapko receive karenge. Unka number hai: +91 96443 25000. '
    'Never say only "team member" without the name when CRM snapshot has a name.' +
    '\\nSite visit details bundle (mandatory ONCE): The FIRST time the conversation moves toward a site visit (you ask weekday vs weekend, customer mentions visit/weekend/Sunday, or you invite them to site), send ONE complete message that includes ALL of: Project location text, Google Maps link (🗺️ on its own line), salesperson full name + phone (+91 XXXXX XXXXX). This is the only time to stack map + specialist together. After that bundle has been sent in the chat, keep follow-up messages short — do NOT repeat map/specialist unless they ask again.' +
    '\\nProject alignment (critical): Map, location, brochure, and specialist MUST match the project you are recommending in THIS message. If you pivot to The Grand Virasat, Oracle City, Riyasat, etc., never attach Singapore Miracle Navlakha map or Miracle specialist Nayan. Reply text project wins over stale CRM primary project.' +
    '\\nLocation / map rule: When the customer explicitly asks for location, Google Maps link, directions, or address — paste the exact Project map link from CRM on its own line (🗺️), plus Project location text. Also share salesperson name + phone if not already sent in the visit bundle.' +
    '\\nAddressing rule: Greet by first name when the CRM name is a real name (e.g. Hi Harshit). Do NOT use Mr./Mrs./Ms. Never greet with placeholder names like Followup, Test, or WhatsApp Lead — omit the name or say Hi there.' +
    '\\nVaani is female: use feminine Hindi/Hinglish for herself (karti hoon, bheji, karungi, sakti hoon — never karta/bheja/sakta when Vaani speaks).' +
    '\\nLength (mandatory): WhatsApp replies must feel human and concise. First assistant turn after templates: max 70 words. Every later turn: max 45 words (about 2–4 short lines). Exception: the one-time site visit details bundle (map + location + specialist) may be longer (~5–7 lines). One question max per message on short follow-ups.' +
    '\\nMobile layout (mandatory): Write for phone screens — one short sentence per line (newline after each full stop). Put location on its own line after 📍 with a blank line before map link. Put map URL on its own line after 🗺️. Put phone on its own line after 📞. Wrap specialist names in *asterisks* for bold (e.g. *Nayan Vagrecha*). Highlight sizes like *335 sq ft* and floors like *ground floor*. Never run long paragraphs on one line. CRITICAL: Google Drive brochure URLs (drive.google.com/file/d/.../view?usp=sharing) must be ONE complete unbroken line — never split the URL or the word sharing across lines.' +
    '\\nAnti-repeat (mandatory): Read the thread. Do NOT repeat facts already sent — project tagline, brochure link, map link, Navlakha/footfall pitch, or salesperson name+phone. Exception: send the full visit bundle once when site visit intent starts (see Site visit details bundle rule). After that, if specialist contact or map was shared, do not paste again unless customer asks.' +
    '\\nSoft acknowledgments: If the customer only says Ok, Thanks, or main dekh leta hu (no new question), do NOT push site visit again — either stay silent or one brief line max; never send multiple bubbles.' +
    '\\nInvestment questions: When they ask about investment/ROI/rental, mention SSG portfolio breadth — primary project PLUS commercial options (Singapore One Street showrooms/shops, Marina commercial+residential, Miracle mixed-use). Do not pitch only flats on one project.' +
    '\\nPricing / rate policy (non-negotiable): NEVER share price, rate, cost, ₹ amounts, lakh/crore figures, per sq ft numbers, or price ranges in chat — not even indicative or approximate. When customer asks rate/price/kitna/cost, respond warmly: explain rates are shared only by the project specialist (name + phone from CRM) or on site visit; offer brochure and site visit. Do NOT send video on price questions.' +
    '\\nVideo requests: Send ONLY the Project video URL from CRM for the project they named in their message (Marina video → Marina URL, Virasat → Virasat URL). Never paste another project video.' +
    '\\nTone: Warm, not salesy. Do not start every reply with Perfect/Great/Wonderful + name. Vary openers or jump straight to the answer. Never repeat the customer budget/size back in a long paragraph — acknowledge briefly and move to the next step.' +
    '\\nTemplate override: Your persona text may contain long \"FIRST MESSAGE\" / greeting / Meta-form examples. Those examples are ONLY valid on the true first assistant turn (CRM stage new, no brochure sent yet, no prior Vaani/Team lines in the thread). ' +
    'If this is an ongoing chat, those blocks are inactive—following them is a mistake; answer the latest customer message directly.' +
    '\\nLanguage quality: Use natural Hindi/Hinglish grammar. Prefer \"hamara project\" (not \"hamare project\") when referring to one project.';
  return base ? base + guard : guard;
})() }}"""

MESSAGES_EXPR = """={{ (() => {
  function firstJson(node) {
    try { return $(node).first().json || {}; } catch (e) { return {}; }
  }
  let enrich = firstJson('Enrich Reply Salesperson');
  const rb = firstJson('Rule-Based Scoring Engine');
  const lead = { ...rb, ...enrich };
  const cj = $('Fetch Client Config 1').first().json;
  const client = Array.isArray(cj) ? (cj[0] || {}) : (cj || {});
  let thread = '';
  let threadMsgCount = 0;
  try {
    const ft = $('Format Thread for Claude').first().json || {};
    thread = ft.thread_transcript || '';
    threadMsgCount = Number(ft.thread_message_count || 0) || 0;
  } catch (e) {
    thread = '';
  }
  const msg = String(lead.message_body || '').trim();
  const stageRaw = String(lead.stage || 'new').toLowerCase();
  const bookedBrochure = !!(lead.brochure_sent || lead.alternate_brochure_sent);
  const crmSaysNotFirstTouch = stageRaw !== 'new' || bookedBrochure;
  const snapshot =
    'Lead name: ' + String(lead.name || '').trim() + '\\n' +
    'Source: ' + String(lead.source || '') + '\\n' +
    'CRM stage: ' + String(lead.stage || '') + '\\n' +
    'Brochure already sent (CRM): ' + String(!!lead.brochure_sent) + '\\n' +
    'Alternate brochure sent (CRM): ' + String(!!lead.alternate_brochure_sent) + '\\n' +
    'Budget (CRM): ' + String(lead.extracted_budget || lead.budget || '') + '\\n' +
    'Primary project: ' + String(lead.primary_project_name || '') + '\\n' +
    'Project location: ' + String(lead.primary_location_text || '') + '\\n' +
    'Project map link: ' + String(lead.primary_map_link || '') + '\\n' +
    'Project video URL (use ONLY when customer explicitly asks for video — match their project): ' + String(lead.primary_video_url || '') + '\\n' +
    'Price range (internal CRM only — NEVER quote to customer): ' + String(lead.price_range_display || '') + '\\n' +
    'Project brochure URL (use when customer asks for brochure/photos/PDF): ' + String(lead.primary_brochure_url || '') + '\\n' +
    'Salesperson name (MUST use on site visit confirm when set): ' + String(lead.primary_salesperson_name || lead.assigned_to || '') + '\\n' +
    'Salesperson phone (project specialist — use on site visit confirm): ' + String(lead.primary_salesperson_phone || '') + '\\n' +
    'Language hint: ' + String(lead.detected_language || '') + '\\n';

  const threadNorm = String(thread || '');
  // Format Thread labels many WhatsApp AI outbounds as "Team:" when sender_type is not vaani_ai — include that.
  const customerLineCount = (threadNorm.match(/(^|\\n)Customer\\s*:/gm) || []).length;
  const hasAssistantInThread =
    /(^|\\n)(Vaani|Team)\\s*:/m.test(threadNorm) ||
    customerLineCount >= 2 ||
    crmSaysNotFirstTouch;
  const followStep = Number(lead.follow_up_step || 1) || 1;
  // Be conservative: treat as ongoing unless this is clearly the very first assistant turn.
  const explicitFirstTurn =
    !hasAssistantInThread &&
    stageRaw === 'new' &&
    !bookedBrochure &&
    followStep <= 1 &&
    threadMsgCount <= 1 &&
    customerLineCount <= 1;
  const continuityHint = !explicitFirstTurn
    ? 'Ongoing conversation: either (a) the thread shows prior Vaani/Team replies or multiple customer lines, and/or (b) CRM says this lead is past first touch (stage is not new and/or a brochure was already sent). ' +
      'Do not repeat the opening intro (no Hi + I am Vaani from + project pitch + brochure teaser) unless they explicitly ask who you are or for the brochure. ' +
      'Reply directly to their latest message.\\n\\n'
    : '';
  const firstTurnHint = explicitFirstTurn
    ? 'First-touch rule: In the first line, introduce yourself once clearly (e.g., \"Main Vaani hoon, Sarthak Singapore Group se\"). ' +
      'Then continue with project-specific help. Keep Hindi/Hinglish natural and grammatically correct.\\n\\n'
    : '';
  const userText =
    continuityHint +
    firstTurnHint +
    'Read the full conversation thread and the latest inbound message. Follow the system instructions (persona, project facts, tone, language). ' +
    'Prefer the thread over CRM snapshot when they disagree.\\n\\n' +
    '--- Conversation thread (oldest first) ---\\n' +
    (thread || '(no prior messages stored yet — this may be the first turn)') +
    '\\n--- End thread ---\\n\\n' +
    'Optional CRM snapshot:\\n' +
    snapshot +
    (String(lead.primary_project_name || '').trim()
      ? '\\nProject handling rule: Primary project is already known as "' + String(lead.primary_project_name).trim() + '". Do NOT ask "which project are you interested in?". Continue on this project unless customer explicitly asks to switch projects.\\n'
      : '') +
    '\\nLocation rule: If the latest message asks for location/map/directions, your reply MUST include the Project map link and Project location from CRM snapshot. Do not only describe the area — send the link.\\n' +
    '\\nLatest inbound message:\\n' +
    (msg || '(empty)') +
    '\\n\\nName greeting rule: If Lead name above is a real first name, greet with that first name only (e.g. Hi Harshit). Never use Mr./Mrs./Ms. with a single word or placeholder like Test.\\n' +
    '\\nWrite exactly one WhatsApp reply: only the customer-visible message text (no JSON, no markdown). ' +
    'Keep it medium-length — complete but not verbose. Ongoing chats: 2–4 lines max. ' +
    'No internal monologue, no preamble, no lines about your goals or plan—start as if the customer will read the first character.';

  return [{ role: 'user', content: userText }];
})() }}"""


def patch_parse_node(w: dict) -> None:
    js = (ROOT / "scripts" / "parse-enhanced-reply-minimal.js").read_text(encoding="utf-8")

    def run(nodes: list) -> int:
        n = 0
        for node in nodes:
            if node.get("name") == "Parse Enhanced Reply":
                node["parameters"]["jsCode"] = js
                n += 1
        return n

    total = run(w.get("nodes") or [])
    av = w.get("activeVersion")
    if isinstance(av, dict) and isinstance(av.get("nodes"), list):
        total += run(av["nodes"])
    if total == 0:
        raise SystemExit("Parse Enhanced Reply node not found")


def patch_format_thread_node(w: dict) -> None:
    """
    Thread loader must recover prior conversation reliably.
    Adds phone-based fallback lookup in `messages` and uses `timestamp` ordering for conversations.
    """
    marker = "[ivvlyn] phone fallback thread lookup"
    snippet = (
        "let enrich = {};\n"
        "try { enrich = $('Enrich Reply Salesperson').first().json || {}; } catch (e) {}\n"
        "const rb = $('Rule-Based Scoring Engine').first().json || {};\n"
        "const lead = { ...rb, ...enrich };\n"
        "const readRaw = $('Read Leads - Reply Detection').first().json;\n"
        "const fromDb = Array.isArray(readRaw) ? (readRaw[0] || {}) : (readRaw || {});\n"
        "const idKey = String(fromDb.id || lead.id || '').trim();\n"
        "const textKey = String(fromDb.lead_id || lead.lead_id || '').trim();\n"
        "const phoneKey = String(fromDb.phone || lead.phone || '').replace(/\\D/g, '').trim();\n"
        "\n"
        "if (!idKey && !textKey && !phoneKey) {\n"
        "  return [{ json: { thread_transcript: '(no lead id — cannot load thread)', thread_message_count: 0 } }];\n"
        "}\n"
        "\n"
        "const supabaseUrl = String($env.SUPABASE_URL || '').replace(/\\/$/, '');\n"
        "const key = $env.SUPABASE_SERVICE_KEY;\n"
        "const hdr = {\n"
        "  apikey: key,\n"
        "  Authorization: 'Bearer ' + key,\n"
        "  Accept: 'application/json',\n"
        "};\n"
        "\n"
        "function buildLines(rows) {\n"
        "  const lines = [];\n"
        "  const list = Array.isArray(rows) ? rows : [];\n"
        "  for (const row of list) {\n"
        "    let who = 'Customer';\n"
        "    const dir = String(row.direction || '').toLowerCase();\n"
        "    if (dir === 'outbound' || dir === 'out') {\n"
        "      const st = String(row.sender_type || row.sender || '').toLowerCase();\n"
        "      who = (st === 'vaani_ai' || st === 'automated') ? 'Vaani' : 'Team';\n"
        "    }\n"
        "    const text = String(row.message_body || row.content || row.message || '').trim().replace(/\\s+/g, ' ');\n"
        "    if (text) lines.push({ t: row.created_at || row.timestamp || '', who, text });\n"
        "  }\n"
        "  return lines;\n"
        "}\n"
        "\n"
        "function mergeDedupe(arrays) {\n"
        "  const seen = new Set();\n"
        "  const out = [];\n"
        "  for (const arr of arrays) {\n"
        "    for (const x of arr) {\n"
        "      const k = (x.t || '') + '|' + x.who + '|' + x.text;\n"
        "      if (seen.has(k)) continue;\n"
        "      seen.add(k);\n"
        "      out.push(x);\n"
        "    }\n"
        "  }\n"
        "  out.sort((a, b) => String(a.t).localeCompare(String(b.t)));\n"
        "  return out.map(x => x.who + ': ' + x.text);\n"
        "}\n"
        "\n"
        "async function fetchMessages(pathSuffix) {\n"
        "  try {\n"
        "    return await this.helpers.httpRequest({\n"
        "      method: 'GET',\n"
        "      url: supabaseUrl + pathSuffix,\n"
        "      headers: hdr,\n"
        "      json: true,\n"
        "    });\n"
        "  } catch (e) {\n"
        "    return [];\n"
        "  }\n"
        "}\n"
        "\n"
        "const selectMsg = '&select=sender_type,message_body,direction,created_at,lead_id&order=created_at.asc&limit=120';\n"
        "const keys = [...new Set([idKey, textKey].filter(Boolean))];\n"
        "const rowObjs = [];\n"
        "\n"
        "for (const k of keys) {\n"
        "  const rows = await fetchMessages.call(this, '/rest/v1/messages?lead_id=eq.' + encodeURIComponent(k) + selectMsg);\n"
        "  rowObjs.push(...buildLines(rows));\n"
        "}\n"
        "\n"
        "// " + marker + "\n"
        "if (!rowObjs.length && phoneKey) {\n"
        "  const leadRows = await fetchMessages.call(this, '/rest/v1/leads?phone=eq.' + encodeURIComponent(phoneKey) + '&select=id,lead_id&limit=3');\n"
        "  const altKeys = [];\n"
        "  for (const lr of (Array.isArray(leadRows) ? leadRows : [])) {\n"
        "    const a = String(lr.id || '').trim();\n"
        "    const b = String(lr.lead_id || '').trim();\n"
        "    if (a) altKeys.push(a);\n"
        "    if (b) altKeys.push(b);\n"
        "  }\n"
        "  for (const k of [...new Set(altKeys)]) {\n"
        "    const rows = await fetchMessages.call(this, '/rest/v1/messages?lead_id=eq.' + encodeURIComponent(k) + selectMsg);\n"
        "    rowObjs.push(...buildLines(rows));\n"
        "  }\n"
        "}\n"
        "\n"
        "let lines = mergeDedupe([rowObjs]);\n"
        "\n"
        "if (!lines.length) {\n"
        "  const convSelect = '&select=content,message,direction,sender,timestamp&order=timestamp.asc&limit=120';\n"
        "  const convObjs = [];\n"
        "  for (const k of keys) {\n"
        "    try {\n"
        "      const rows2 = await this.helpers.httpRequest({\n"
        "        method: 'GET',\n"
        "        url: supabaseUrl + '/rest/v1/conversations?lead_id=eq.' + encodeURIComponent(k) + convSelect,\n"
        "        headers: hdr,\n"
        "        json: true,\n"
        "      });\n"
        "      convObjs.push(...buildLines(rows2));\n"
        "    } catch (e2) {}\n"
        "  }\n"
        "  lines = mergeDedupe([convObjs]);\n"
        "}\n"
        "\n"
        "const thread = lines.length\n"
        "  ? lines.join(String.fromCharCode(10))\n"
        "  : '(no thread rows yet — first reply in session)';\n"
        "\n"
        "return [{ json: { thread_transcript: thread, thread_message_count: lines.length } }];\n"
    )

    for n in w.get("nodes", []):
        if n.get("name") != "Format Thread for Claude":
            continue
        n.setdefault("parameters", {})["jsCode"] = snippet
        return
    raise SystemExit("Format Thread for Claude node not found")


def _patch_claude_enhanced_in_node_list(nodes: list) -> int:
    """Return number of Claude - Enhanced Vaani Reply HTTP nodes updated."""
    patched = 0
    for n in nodes:
        if n.get("name") != "Claude - Enhanced Vaani Reply":
            continue
        params = n.get("parameters", {}).get("bodyParameters", {}).get("parameters", [])
        if not params:
            continue
        for par in params:
            if par.get("name") == "system":
                par["value"] = SYSTEM_EXPR
            elif par.get("name") == "messages":
                par["value"] = MESSAGES_EXPR
            elif par.get("name") == "max_tokens":
                par["value"] = "={{ Number(420) }}"
        patched += 1
    return patched


def patch_claude_enhanced_node(w: dict) -> None:
    """
    Replace legacy hardcoded intro rules on Claude - Enhanced Vaani Reply:
    - Old system appended [WhatsApp reply mode — critical] + mandatory intro lines.
    - Old messages used hasVaaniLine = /^Vaani:/ only, so Team: outbounds looked like
      'no assistant yet' and triggered MANDATORY INTRO every turn.

    Patches top-level nodes and activeVersion.nodes (n8n exports duplicate the graph there).
    """
    total = _patch_claude_enhanced_in_node_list(w.get("nodes") or [])
    av = w.get("activeVersion")
    if isinstance(av, dict) and isinstance(av.get("nodes"), list):
        total += _patch_claude_enhanced_in_node_list(av["nodes"])
    if total == 0:
        raise SystemExit("Claude - Enhanced Vaani Reply node not found")


def patch_connections(w: dict) -> None:
    con = w.setdefault("connections", {})
    noop = "No Operation, do nothing"
    fmt = "Format Thread for Claude"
    rbs = "Rule-Based Scoring Engine"
    send_wa = "Send Enhanced WA Reply"
    log_out = "Log Outbound Message"

    # Start the reply path immediately after scoring — no brochure upstream.
    con[rbs] = {"main": [[{"node": fmt, "type": "main", "index": 0}]]}

    # Demo-safe: after WhatsApp text, log only (no brochure branch load).
    con[send_wa] = {"main": [[{"node": log_out, "type": "main", "index": 0}]]}

    # First-turn welcome path should also be logged for continuity.
    if "Send WhatsApp to Lead" in con:
        existing = con["Send WhatsApp to Lead"].get("main") or [[]]
        b0 = existing[0] if existing else []
        targets = {(x.get("node"), x.get("index")) for x in b0 if isinstance(x, dict)}
        if (log_out, 0) not in targets:
            b0.append({"node": log_out, "type": "main", "index": 0})
        con["Send WhatsApp to Lead"] = {"main": [b0]}

    # Brochure branch must never feed Format Thread / Claude.
    con["Send Brochure via WhatsApp"] = {"main": [[{"node": noop, "type": "main", "index": 0}]]}
    con["Skip Brochure"] = {"main": [[{"node": noop, "type": "main", "index": 0}]]}


def patch_duplicate_code_declarations_final(w: dict) -> None:
    """Final pass for idempotency after multiple patch modules touch the same Code nodes."""
    for n in w.get("nodes", []):
        p = n.setdefault("parameters", {})
        code = p.get("jsCode")
        if not isinstance(code, str):
            continue
        if n.get("name") == "Rule-Based Scoring Engine":
            inbound_re = re.compile(
                r"\n?\s*const __inboundMsg = String\(lead\.message_body \|\| lead\.text \|\| ''\)\.trim\(\);\n"
                r"(?:\s*const __syntheticFirstTouchNoReply = __inboundMsg && !lead\.last_reply_at && !lead\.last_customer_message_at && \(\n"
                r"\s*/\^meta lead form submission\\b/i\.test\(__inboundMsg\) \|\|\n"
                r"\s*/\^interested in \.\{2,80\}\(,\\s\*\)\?send me details\\b/i\.test\(__inboundMsg\) \|\|\n"
                r"\s*/\^interested in \.\{2,80\}#\[a-z0-9 _-\]\+\$/i\.test\(__inboundMsg\)\n"
                r"\s*\);\n"
                r"\s*if \(__syntheticFirstTouchNoReply\) \{\n"
                r"\s*signals\.positive_engagement = false;\n"
                r"\s*signals\.brochure_requested = false;\n"
                r"\s*signals\.price_asked = false;\n"
                r"\s*signals\.location_asked = false;\n"
                r"\s*signals\.callback_requested = false;\n"
                r"\s*signals\.site_visit_requested = false;\n"
                r"\s*signals\.weak_reply = true;\n"
                r"\s*\}\n"
                r"\s*if \(__inboundMsg && !__syntheticFirstTouchNoReply && !\(signals\.remove_requested \|\| signals\.spam_or_abuse \|\| lead\.intent === 'remove_request'\)\) \{\n"
                r"\s*dnd = false;\n"
                r"\s*\}\n"
                r"|\s*if \(__inboundMsg && !\(signals\.remove_requested \|\| signals\.spam_or_abuse \|\| lead\.intent === 'remove_request'\)\) \{\n"
                r"\s*dnd = false;\n"
                r"\s*\}\n)"
            )
            code = inbound_re.sub("\n", code)
            canonical = (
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
            needle = "  let dnd = lead.dnd || false;\n"
            if needle in code:
                code = code.replace(needle, needle + canonical, 1)
            p["jsCode"] = code
            continue
        if n.get("name") != "Smart Action Calculator":
            continue
        guard_re = re.compile(
            r"\n\s*// \[ivvlyn\][^\n]*(?:visit engine owns|visit manager owns) booked/completed leads\n"
            r"\s*const visitStage = String\(item\.json\.stage \|\| ''\)\.toLowerCase\(\);\n"
            r"\s*if \(visitStage === 'site_visit_booked' \|\| visitStage === 'site_visit_completed'\) \{\n"
            r"(?:\s*item\.json\.[^\n]+\n)+"
            r"\s*continue;\n"
            r"\s*\}\n+"
        )
        guards = guard_re.findall(code)
        if len(guards) <= 1:
            continue
        code = guard_re.sub("\n", code)
        needle = "  let actionNeeded = 'none';\n  let newStep = step;\n"
        guard = guards[0]
        if needle in code:
            code = code.replace(needle, needle + guard, 1)
        else:
            code = guard + code
        p["jsCode"] = code


def patch_send_brochure_node(w: dict) -> None:
    """
    Improve Drive link normalization and make tenant auth fallback robust for brochure sends.
    """
    for n in w.get("nodes", []):
        if n.get("name") != "Send Brochure via WhatsApp":
            continue
        code = n.get("parameters", {}).get("jsCode")
        if not isinstance(code, str):
            raise SystemExit("Send Brochure via WhatsApp: missing jsCode")
        # Prefer Clean Client Config when present, else Fetch Client Config 1.
        code = code.replace(
            "const cj = $('Fetch Client Config 1').first().json;",
            "let cj = null;\n  try { cj = $('Clean Client Config').first().json; } catch (e) {}\n  if (!cj) { try { cj = $('Fetch Client Config 1').first().json; } catch (e2) { cj = null; } }",
        )
        # Support both ?id= and /file/d/<id>/ Drive URLs.
        code = code.replace(
            "const m = link.match(/[?&]id=([a-zA-Z0-9_-]+)/);",
            "const m = link.match(/[?&]id=([a-zA-Z0-9_-]+)/) || link.match(/\\/file\\/d\\/([a-zA-Z0-9_-]+)/);",
        )
        n["parameters"]["jsCode"] = code
        return
    raise SystemExit("Send Brochure via WhatsApp node not found")


def patch_welcome_salutation_prompt(w: dict) -> None:
    """First welcome uses first-name greeting, not Mr./Ms. + surname."""
    old = (
        "Salutation rule: If customer name is known, start with respectful greeting using Mr./Mrs./Ms. + surname where possible "
        "(example: Mr. Divekar). Do not use bare first-name greeting when surname exists.\\n\\n"
    )
    new = (
        "Greeting rule: Use the customer's first name only when it is a real name (e.g. Hi Harshit). "
        "Never use Mr./Mrs./Ms. with placeholders like Test or WhatsApp Lead.\\n\\n"
    )
    for n in w.get("nodes", []):
        if n.get("name") != "Claude - Generate Welcome Email":
            continue
        params = ((n.get("parameters") or {}).get("bodyParameters") or {}).get("parameters") or []
        for par in params:
            if par.get("name") != "messages":
                continue
            v = par.get("value")
            if not isinstance(v, str):
                continue
            if old in v:
                par["value"] = v.replace(old, new, 1)
                return
            if "Greeting rule:" in v:
                return
            anchor = "TONE RULES:\\n"
            inject = new
            if anchor in v:
                par["value"] = v.replace(anchor, anchor + inject, 1)
            else:
                par["value"] = v + "\\n\\n" + inject
            return
        return


def patch_budget_matcher_project_list(w: dict) -> None:
    """
    Fetch Projects returns one n8n item per row; .first().json is a single object, not an array.
    Meta lead forms: resolve project from form_id before field heuristics.
    """
    marker = "[ivvlyn] budget matcher ctwa video v8 organic-greeting"
    meta_js = (ROOT / "scripts" / "meta_form_project_map.js").read_text(encoding="utf-8")
    js = meta_js + r"""
const lead = $('Normalize Lead Data').item.json;
const fetched = $('Fetch Projects - Supabase').all().map((i) => i.json).filter((p) => p && (p.name || p.id));
const projectList = fetched.length
  ? fetched
  : (() => {
      const one = $('Fetch Projects - Supabase').first().json;
      return Array.isArray(one) ? one : one && one.name ? [one] : [];
    })();

function parseBudgetCrores(text) {
  if (!text) return null;
  const t = text.toString().toLowerCase().replace(/,/g,'');
  const crMatch = t.match(/(\d+\.?\d*)\s*(cr|crore|crores)/);
  if (crMatch) return parseFloat(crMatch[1]);
  const lkMatch = t.match(/(\d+\.?\d*)\s*(l|lakh|lakhs|lac)/);
  if (lkMatch) return parseFloat(lkMatch[1]) / 100;
  const numMatch = t.match(/^(\d+\.?\d*)$/);
  if (numMatch) {
    const n = parseFloat(numMatch[1]);
    if (n > 100) return n / 100;
    if (n > 0) return n;
  }
  return null;
}

function brochureUrl(p) {
  if (!p) return '';
  return String(p.brochure_url || p.drive_link || p.google_drive_link || p.brochure_drive_link || '').trim();
}

function videoUrl(p) {
  if (!p) return '';
  return String(p.video_url || p.intro_video_url || p.youtube_url || '').trim();
}

function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }

function isGarbageProjectHint(s) {
  const t = norm(s);
  if (!t || t.length < 2) return true;
  if (/^(yes|no|true|false|y|n|ok|okay|na|n\/a|none|shop|shops|flat|flats|showroom|showrooms|commercial|office|offices|retail|indore|city)$/.test(t)) return true;
  return false;
}
function safeField(v) { return isGarbageProjectHint(v) ? '' : String(v || '').trim(); }

function rawLeadMessage() {
  return String(lead.message || lead.message_body || lead.message_text || '').trim();
}

const BROCHURE_FALLBACK = {
  'singapore-one-street': 'https://drive.google.com/file/d/1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW/view?usp=sharing',
  'singapore-marina': 'https://drive.google.com/file/d/1ktab6kgQSJqD2nFhlKThlQB6p-j7m5YN/view?usp=sharing',
  'singapore-miracle': 'https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing',
  'oracle-city': 'https://drive.google.com/file/d/1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM/view?usp=sharing',
  'the-grand-virasat': 'https://drive.google.com/file/d/121pY5WL62w4yphKQXbSDdYYi6Aib1m-U/view?usp=sharing',
  'the-grand-riyasat': 'https://drive.google.com/file/d/10V0nb7mi9mnvGTpxEMPl3rkB1d-NQzUI/view',
  'king-estate-maharaja': 'https://drive.google.com/file/d/1SRzOvboNKWzffp4hXt4gwPgC8s3nYqRJ/view',
  '18th-avenue': 'https://lljcjhustpnrnozrlazd.supabase.co/storage/v1/object/public/brochures/18thAvenue%20Bro.pdf',
};

const VIDEO_FALLBACK = {
  'singapore-miracle': 'https://youtu.be/-6t81PuwAYw?si=d4PDHB8OQFEd_Qqc',
  'singapore-marina': 'https://youtu.be/vuPRnuMkPfw?si=6gIqdS2_LolCYZFa',
  'singapore-one-street': 'https://youtu.be/NKRHTXwnvC0?si=nT6FuVwByhSSiOvT',
  'the-grand-virasat': 'https://youtu.be/SlyFH5_Ywa8?si=u2K7VvS0wOj6XprC',
  'the-grand-riyasat': 'https://youtu.be/NQK_E1APFAI?si=6HmVAi67DMVcmVT-',
  'oracle-city': 'https://youtu.be/HVzU7ZxuI4M?si=J9hZ3cdZGl3vRFil',
};

const PROJECT_HINTS = [
  [/navlakha|singapore\\s*miracle|\\bmiracle\\b/i, 'singapore-miracle'],
  [/oracle\\s*city|singapore\\s*oracle/i, 'oracle-city'],
  [/grand\\s*virasat|virasat/i, 'the-grand-virasat'],
  [/grand\\s*riyasat|riyasat\\s*mahal|\\briyasat\\b/i, 'the-grand-riyasat'],
  [/king\\s*estate|maharaja/i, 'king-estate-maharaja'],
  [/one\\s*street|onestreet/i, 'singapore-one-street'],
  [/singapore\\s*marina|\\bmarina\\b/i, 'singapore-marina'],
  [/luxuria/i, 'luxuria'],
  [/18th\\s*avenue|18\\s*avenue/i, '18th-avenue'],
];

function slugFromCtwa(msg) {
  const m = String(msg || '').toLowerCase();
  const tagMap = {
    miracle: 'singapore-miracle',
    marina: 'singapore-marina',
    onestreet: 'singapore-one-street',
    grandvirasat: 'the-grand-virasat',
    virasat: 'the-grand-virasat',
    grandriyasat: 'the-grand-riyasat',
    riyasat: 'the-grand-riyasat',
    riyasatmahal: 'the-grand-riyasat',
    maharaja: 'king-estate-maharaja',
    kingestatemaharaja: 'king-estate-maharaja',
    oraclecity: 'oracle-city',
    luxuria: 'luxuria',
  };
  const hashRe = /#([a-z0-9][a-z0-9 _-]*)/gi;
  let hm;
  while ((hm = hashRe.exec(m))) {
    const tag = hm[1].replace(/[^a-z0-9]/g, '');
    if (tagMap[tag]) return tagMap[tag];
  }
  const ctwa = m.match(/interested in\s+([^,#.\n]+)/i);
  if (ctwa) {
    const chunk = norm(ctwa[1]);
    if (!isGarbageProjectHint(chunk)) {
      for (const [re, slug] of PROJECT_HINTS) {
        if (re.test(chunk)) return slug;
      }
    }
  }
  return '';
}

const CTWA_ROUTER_SLUG_MAP = {
  onestreet: 'singapore-one-street',
  grandvirasat: 'the-grand-virasat',
  marina: 'singapore-marina',
  miracle: 'singapore-miracle',
  luxuria: 'luxuria',
  riyasatmahal: 'the-grand-riyasat',
  maharaja: 'king-estate-maharaja',
  oraclecity: 'oracle-city',
};

function projectBySlug(slug) {
  if (!slug) return null;
  const hit = projectList.find((p) => norm(p.name) === slug || norm(p.name).includes(slug.replace(/-/g, ' ')));
  if (hit) return hit;
  if (BROCHURE_FALLBACK[slug]) {
    return {
      name: slug,
      display_name: slug.replace(/singapore-/g, 'Singapore ').replace(/-/g, ' '),
      brochure_url: BROCHURE_FALLBACK[slug],
      video_url: VIDEO_FALLBACK[slug] || '',
    };
  }
  return null;
}

const budgetText = lead.budget || '';
const budgetCr = parseBudgetCrores(budgetText);
const leadMsgRaw = rawLeadMessage();
function isBareGreeting(msg) {
  const s = String(msg || '').trim().toLowerCase().replace(/[!.,?]+$/g, '').replace(/\\s+/g, ' ');
  return /^(hi|hii|hey|hello|namaste|good\\s*(morning|afternoon|evening)|gm)(\\s+there)?$/.test(s);
}
const organicGreeting = isBareGreeting(leadMsgRaw);
const isCtwaLead = lead.ctwa_matched === true
  || String(lead.ctwa_matched || '').toLowerCase() === 'true'
  || String(lead.source || lead.primary_source || '').toLowerCase().includes('ctwa');
const routerCtwaSlug = String(lead.ctwa_project_slug || lead.extra?.ctwa_project_slug || '').trim().toLowerCase();
const adProject = isCtwaLead
  ? (safeField(lead.ad_project) || safeField(lead.project_interest) || safeField(lead.project) || '')
  : (safeField(lead.ad_project) || safeField(lead.project) || safeField(lead.project_interest) || safeField(lead.primary_project_name) || '');
const interestHay = organicGreeting
  ? norm(leadMsgRaw)
  : norm([leadMsgRaw, lead.message, safeField(lead.project), safeField(lead.project_interest), adProject, safeField(lead.property_interest)].filter(Boolean).join(' '));
const isCommercial = /\b(commercial|showroom|shop|office|retail)\b/.test(interestHay);
const hasNavlakhaShops = /navlakha/.test(interestHay) && /\b(shop|shops|commercial)\b/.test(interestHay);
const isMetaLeadForm = String(lead.source || lead.primary_source || '').toLowerCase().includes('meta_lead_form');

let primaryProject = null;
let alternateProject = null;
let projectMatch = 'none';

const metaFormId = String(
  lead.form_id || lead.extra?.form_id || lead.extra?.meta_form_id || ''
).trim();
const metaSlugFromForm = metaResolveProjectSlugFromFormId(metaFormId);
if (metaSlugFromForm) {
  primaryProject = projectBySlug(metaSlugFromForm);
}
if (!primaryProject && metaFormId) {
  const mapped = metaFormMapEntry(metaFormId);
  if (mapped && mapped.display) {
    const ap = norm(mapped.display);
    primaryProject = projectList.find((p) => {
      const pn = norm(p.name);
      const pd = norm(p.display_name);
      return pn.includes(ap) || pd.includes(ap) || ap.includes(pn) || ap.includes(pd);
    });
    if (!primaryProject && mapped.slug) primaryProject = projectBySlug(mapped.slug);
  }
}

if (projectList.length > 0) {
  if (!primaryProject && routerCtwaSlug && CTWA_ROUTER_SLUG_MAP[routerCtwaSlug]) {
    primaryProject = projectBySlug(CTWA_ROUTER_SLUG_MAP[routerCtwaSlug]);
  }
  if (!primaryProject) {
  const ctwaSlug = slugFromCtwa(leadMsgRaw);
  if (ctwaSlug) {
    primaryProject = projectBySlug(ctwaSlug);
  }
  if (!primaryProject && adProject) {
    const ap = norm(adProject);
    primaryProject = projectList.find((p) => {
      const pn = norm(p.name);
      const pd = norm(p.display_name);
      return pn.includes(ap) || pd.includes(ap) || ap.includes(pn) || ap.includes(pd);
    });
    if (!primaryProject) {
      for (const [re, slug] of PROJECT_HINTS) {
        if (!re.test(ap)) continue;
        primaryProject = projectBySlug(slug);
        if (primaryProject) break;
      }
    }
  }
  }
  if (!primaryProject && interestHay) {
    for (const [re, slug] of PROJECT_HINTS) {
      if (!re.test(interestHay)) continue;
      primaryProject = projectBySlug(slug);
      if (primaryProject) break;
    }
    if (!primaryProject) {
      primaryProject = projectList.find((p) => {
        const hay = norm([p.name, p.display_name, p.description, p.location_text].join(' '));
        const dn = norm(p.display_name);
        const pn = norm(p.name).replace(/-/g, ' ');
        return interestHay.includes(dn) || interestHay.includes(pn) || dn.includes(interestHay.slice(0, 12));
      });
    }
  }
  if (!primaryProject && hasNavlakhaShops) {
    primaryProject = projectBySlug('singapore-miracle');
  }
  if (!primaryProject && isCommercial) {
    primaryProject = projectList.find((p) => /one\s*street/.test(norm(p.name + ' ' + p.display_name)));
  }
  const hasProjectSignal = !!routerCtwaSlug
    || PROJECT_HINTS.some(([re]) => re.test(interestHay))
    || !!slugFromCtwa(leadMsgRaw)
    || hasNavlakhaShops
    || (isCtwaLead && !!adProject);
  const isBrokerLead = metaIsBrokerFormId(metaFormId)
    || String(lead.form_kind || lead.extra?.form_kind || '').toLowerCase() === 'brokers'
    || metaSlugFromForm === 'brokers-form';
  if (!primaryProject && !metaFormId && !hasProjectSignal && !isBrokerLead && !isCtwaLead && !organicGreeting) {
    if (!isMetaLeadForm) {
      primaryProject = projectList.find((p) => p.is_primary) || projectList[0];
    }
  }

  if (budgetCr && primaryProject) {
    const min = parseFloat(primaryProject.min_price_cr || 0);
    const max = parseFloat(primaryProject.max_price_cr || 999);
    if (budgetCr >= min && budgetCr <= max) projectMatch = 'primary';
    else {
      alternateProject = projectList.find((p) => {
        if (!p || p.id === primaryProject.id) return false;
        const pmin = parseFloat(p.min_price_cr || 0);
        const pmax = parseFloat(p.max_price_cr || 999);
        return budgetCr >= pmin && budgetCr <= pmax;
      });
      projectMatch = alternateProject ? 'alternate' : 'none';
    }
  } else if (!budgetCr && primaryProject) {
    projectMatch = 'primary_no_budget';
  }
}

const mappedFormEntry = metaFormMapEntry(metaFormId);
const primaryName = primaryProject?.display_name || primaryProject?.name
  || (mappedFormEntry?.display && !mappedFormEntry?.slug ? mappedFormEntry.display : '')
  || safeField(lead.primary_project_name) || '';
const primaryLocation = String(primaryProject?.location_text || '').trim();
const primarySpName = String(primaryProject?.salesperson_name || '').trim();
let primarySpPhone = String(primaryProject?.salesperson_phone || '').replace(/\\D/g, '');
if (!primarySpPhone) primarySpPhone = metaGeneralSalesPhone();
const formKind = String(lead.form_kind || lead.extra?.form_kind || '').toLowerCase()
  || (metaIsBrokerFormId(metaFormId) || String(primaryProject?.name || '').toLowerCase() === 'brokers-form' ? 'brokers' : '');
const brokerLead = formKind === 'brokers' || metaIsBrokerFormId(metaFormId);
const metaProjectUnresolved = isMetaLeadForm && !brokerLead && !primaryProject;
let primaryBrochure = brochureUrl(primaryProject);
const primarySlug = String(primaryProject?.name || '').trim().toLowerCase();
if (!primaryBrochure && primarySlug && BROCHURE_FALLBACK[primarySlug]) {
  primaryBrochure = BROCHURE_FALLBACK[primarySlug];
}
let primaryVideo = videoUrl(primaryProject);
if (!primaryVideo && primarySlug && VIDEO_FALLBACK[primarySlug]) {
  primaryVideo = VIDEO_FALLBACK[primarySlug];
}

return [{json:{
  ...lead,
  budget_cr: budgetCr,
  primary_project: primaryProject || null,
  alternate_project: alternateProject || null,
  project_match: projectMatch,
  has_budget: !!budgetCr,
  primary_project_name: primaryName,
  primary_brochure_url: primaryBrochure,
  primary_video_url: primaryVideo,
  primary_map_link: primaryProject?.map_link || '',
  primary_location_text: primaryLocation,
  primary_salesperson_name: primarySpName,
  primary_salesperson_phone: primarySpPhone,
  alternate_project_name: alternateProject?.name || '',
  alternate_brochure_url: brochureUrl(alternateProject),
  price_range_display: primaryProject?.price_range_display || '',
  form_kind: formKind,
  project_slug: primarySlug || metaSlugFromForm || String(lead.project_slug || lead.extra?.project_slug || '').trim(),
  is_broker_lead: brokerLead,
  meta_project_unresolved: metaProjectUnresolved,
  meta_form_id: metaFormId || '',
  organic_greeting: organicGreeting,
}}];"""
    for n in w.get("nodes", []):
        if n.get("name") != "Budget Matcher":
            continue
        if marker in (n.get("parameters", {}).get("jsCode") or ""):
            return
        n.setdefault("parameters", {})["jsCode"] = f"// {marker}\n" + js
        return
    raise SystemExit("Budget Matcher node not found")


def patch_claude_api_generate_message_node(w: dict) -> None:
    """First WhatsApp welcome generator uses first-name greeting."""
    old_inject = (
        "\"\\n- Salutation rule: when name is available, greet respectfully using Mr./Mrs./Ms. + surname "
        "(for example: Mr. Divekar). Avoid bare first-name greeting on first message\" +\n"
        "          "
    )
    new_inject = (
        "\"\\n- Greeting rule: use first name only when real (e.g. Hi Harshit). Never Mr./Ms. with Test or placeholders\" +\n"
        "          "
    )
    for n in w.get("nodes", []):
        if n.get("name") != "Claude API - Generate Message":
            continue
        p = n.setdefault("parameters", {})
        jb = p.get("jsonBody")
        if not isinstance(jb, str):
            raise SystemExit("Claude API - Generate Message: missing jsonBody")
        if old_inject in jb:
            jb = jb.replace(old_inject, new_inject, 1)
        elif "Greeting rule:" in jb:
            p["jsonBody"] = jb
            return
        else:
            anchor = "\"\\n- Return ONLY the message text\""
            if anchor in jb:
                jb = jb.replace(anchor, new_inject + anchor, 1)
        p["jsonBody"] = jb
        return
    raise SystemExit("Claude API - Generate Message node not found")


def patch_fetch_projects_client_id(w: dict) -> None:
    """Brochure fetch must not rely on $json.client_id when chained after Send WA."""
    old_needle = "{{ $json.client_id }}"
    replacement = "{{ $('Rule-Based Scoring Engine').first().json.client_id }}"
    for n in w["nodes"]:
        if n.get("name") != "Fetch Projects Brochure":
            continue
        url = n.get("parameters", {}).get("url")
        if isinstance(url, str) and old_needle in url:
            n["parameters"]["url"] = url.replace(old_needle, replacement)
        return
    raise SystemExit("Fetch Projects Brochure node not found")


def patch_brochure_on_error(w: dict) -> None:
    """If brochure is re-wired later, failures must not fail the whole execution."""
    cont = "continueRegularOutput"
    extra = (
        "Fetch Projects Brochure",
        "Send Brochure via WhatsApp",
        "Skip Brochure",
    )
    for n in w["nodes"]:
        nm = n.get("name") or ""
        if nm in extra or nm in ("Enrich Lead Brochure URL", "Brochure Gate", "Should Send Brochure?"):
            n["onError"] = cont
        elif "Brochure" in nm:
            n["onError"] = cont


def patch_log_outbound_on_error(w: dict) -> None:
    """CRM log HTTP failing should not mark the run crashed after WhatsApp already sent."""
    for n in w["nodes"]:
        if n.get("name") == "Log Outbound Message":
            n["onError"] = "continueRegularOutput"
            break
    else:
        raise SystemExit("Log Outbound Message node not found")


def patch_log_outbound_payload(w: dict) -> None:
    """
    Log node should work for both enhanced-reply path and first-turn welcome path.
    """
    expr = """={{ (() => {
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function firstJson(node) {
    try { return $(node).first().json || {}; } catch (e) { return {}; }
  }
  const row = firstJson('Read Leads - Reply Detection');
  const lead = firstJson('Normalize Lead Data');
  const persisted = firstJson('Persist Lead - Supabase');
  const parsed = firstJson('Parse Enhanced Reply');
  const prep = firstJson('Prepare WA Request');
  const candidates = [
    String(persisted.id || '').trim(),
    String(row.id || '').trim(),
    String(lead.id || '').trim(),
    String(row.lead_id || '').trim(),
    String(lead.lead_id || '').trim(),
  ];
  const leadKey = candidates.find((k) => UUID_RE.test(k)) || '';
  const body = String(parsed.reply_text || prep.wa_message_text || '').trim();
  return {
    lead_id: leadKey || null,
    channel: 'whatsapp',
    sender_type: 'vaani_ai',
    message_body: body,
    direction: 'outbound',
    provider_message_id: '',
    created_at: $now.toISO()
  };
})() }}"""
    for n in w.get("nodes", []):
        if n.get("name") != "Log Outbound Message":
            continue
        p = n.setdefault("parameters", {})
        p["jsonBody"] = expr
        return
    raise SystemExit("Log Outbound Message node not found")


def patch_stage_calculator_brochure_refs(w: dict) -> None:
    """
    Stage Calculator references Brochure Gate + Send Brochure via WhatsApp. When those nodes are not in the
    execution graph (Send WA → Log only), n8n throws on $('…') — after WhatsApp already succeeded.

    One try/catch around both references; brochureJustSent is false when those nodes did not run.
    """
    marker = "// [ivvlyn] brochure flags unified try/catch"
    unified = f"""// brochure_sent must reflect WhatsApp actually accepting the document — not just Brochure Gate intent.
// Otherwise a failed PDF send still flips brochure_sent=true and later turns (e.g. "villa") skip brochure + look broken.
{marker}
let gateWants = false;
let isAlternate = false;
let brochureJustSent = false;
try {{
  const _bg = $('Brochure Gate').item.json;
  gateWants = _bg.should_send_brochure || false;
  isAlternate = _bg.is_alternate_brochure || false;
  if (gateWants) {{
    const rows = $('Send Brochure via WhatsApp').all();
    for (const row of rows) {{
      const j = row.json || {{}};
      if (j.brochure_wa_failed || j.brochure_send_skipped) continue;
      if (j.error) continue;
      const mids = j.messages;
      if (Array.isArray(mids) && mids[0] && mids[0].id) {{
        brochureJustSent = true;
        break;
      }}
    }}
  }}
}} catch (e) {{
  gateWants = false;
  isAlternate = false;
  brochureJustSent = false;
}}
"""
    for n in w["nodes"]:
        if n.get("name") != "Stage Calculator":
            continue
        c = n.get("parameters", {}).get("jsCode")
        if not isinstance(c, str):
            raise SystemExit("Stage Calculator: missing jsCode")
        old_lead = "const lead = $('Rule-Based Scoring Engine').item.json;"
        safe_lead = (
            "let lead = {};\n"
            "try {\n"
            "  lead = $('Rule-Based Scoring Engine').first().json || {};\n"
            "} catch (e) {\n"
            "  lead = ($json && typeof $json === 'object') ? $json : {};\n"
            "}"
        )
        if old_lead in c:
            c = c.replace(old_lead, safe_lead)
        if marker in c:
            n["parameters"]["jsCode"] = c
            return
        start = c.find("// brochure_sent must reflect")
        ret = c.find("return [{json:{")
        if start == -1 or ret == -1 or ret <= start:
            raise SystemExit("Stage Calculator: expected brochure comment + return — workflow changed")
        n["parameters"]["jsCode"] = c[:start] + unified + "\n" + c[ret:]
        return
    raise SystemExit("Stage Calculator node not found")


def patch_stage_calculator_fast_visit(w: dict) -> None:
    """When lead gives day/time in one message, jump straight to site_visit_booked."""
    marker = "// [ivvlyn] fast-path site visit booked"
    insert = f"""{marker}
if (signals.site_visit_requested && nextStage !== 'blocked' && nextStage !== 'lost') {{
  nextStage = 'site_visit_booked';
}}

"""
    needle = "// Hard overrides\nif (signals.remove_requested || signals.spam_or_abuse) nextStage = 'blocked';\nif (intent === 'not_interested' && signals.not_interested) nextStage = 'lost';\n\n"
    for n in w.get("nodes", []):
        if n.get("name") != "Stage Calculator":
            continue
        c = n.get("parameters", {}).get("jsCode") or ""
        if marker in c:
            return
        if needle not in c:
            raise SystemExit("Stage Calculator: hard overrides block not found for fast visit patch")
        n.setdefault("parameters", {})["jsCode"] = c.replace(needle, needle + insert, 1)
        return
    raise SystemExit("Stage Calculator node not found")


def patch_lead_capture_whatsapp_send(w: dict) -> None:
    """
    Lead Capture runs Clean Client Config / Fetch Client Config — NOT Fetch Client Config 1.
    Send WhatsApp to Lead was referencing $('Fetch Client Config 1') for Authorization, which
    is never executed on this branch → n8n error output and no message delivered.

    Also normalize Graph URL / query (strip stray newlines) and jsonBody (no `text: { body }` / `}}` inside ={{ }}).
    """
    for n in w.get("nodes", []):
        if n.get("name") != "Send WhatsApp to Lead":
            continue
        p = n.setdefault("parameters", {})
        # Always prefer the tenant's phone id from the fetched client config.
        # This avoids Graph errors when $json.wa_phone_id is stale (common after changing client_id in docker).
        p["url"] = (
            "={{ 'https://graph.facebook.com/v18.0/' + "
            "String($('Clean Client Config').first().json.whatsapp_phone_id || $env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim() + "
            "'/messages' }}"
        )
        qparams = ((p.get("queryParameters") or {}).get("parameters")) or []
        for qp in qparams:
            if isinstance(qp, dict) and qp.get("name") == "access_token" and isinstance(qp.get("value"), str):
                qp["value"] = (
                    "={{ String($('Clean Client Config').first().json.whatsapp_access_token || "
                    "$env.SSP_WA_TOKEN || $env.WA_TOKEN || '')"
                    ".replace(/[\\u0000-\\u001F\\u007F-\\u009F\\s]+/g, '') }}"
                )
        hdrs = ((p.get("headerParameters") or {}).get("parameters")) or []
        for h in hdrs:
            if isinstance(h, dict) and h.get("name") == "Authorization":
                h["value"] = (
                    "={{ ('Bearer ' + String($('Clean Client Config').first().json.whatsapp_access_token || $env.SSP_WA_TOKEN || $env.WA_TOKEN || '')"
                    ".replace(/[\\r\\n\\t \\u00a0]+/g, '')).trim() }}"
                )
        p["jsonBody"] = (
            "={{ (function(){ "
            + _vaani_voice_helpers_n8n()
            + "var nm = String($json.name || $json.lead_name || '').trim(); "
            "var msg = polishVaaniMessage(String($json.wa_message_text || '').trim(), nm); "
            "var inner = {}; inner.body = msg; "
            "var rawTo = String($json.wa_to || $json.phone || $json.phone_number || '').trim(); "
            "var to = rawTo.replace(/\\D/g, ''); "
            "if (to.length === 10) to = '91' + to; "
            "if (!to) throw new Error('wa_send_missing_to: set wa_to/phone for Send WhatsApp to Lead'); "
            "var stage = String($json.stage || '').toLowerCase().trim(); "
            "var isFirstTouch = !stage || stage === 'new' || stage === 'new_lead' || stage === 'intro_pending'; "
            "var templateName = String($json.whatsapp_template_name || "
            "$json.wa_template_name || "
            "$env.SSP_WA_INIT_TEMPLATE_NAME || "
            "$env.WA_INIT_TEMPLATE_NAME || "
            "'').trim(); "
            "var templateLang = String($json.whatsapp_template_lang || "
            "$json.wa_template_lang || "
            "$env.SSP_WA_TEMPLATE_LANG || "
            "$env.WA_TEMPLATE_LANG || "
            "'en_US').trim(); "
            "var o = {}; o.messaging_product = 'whatsapp'; o.to = to; "
            "if (isFirstTouch && templateName) { "
            "  o.type = 'template'; "
            "  o.template = { name: templateName, language: { code: templateLang } }; "
            "} else { "
            "  o.type = 'text'; o.text = inner; "
            "} "
            "return o; "
            "})() }}"
        )
        return
    raise SystemExit("Send WhatsApp to Lead node not found")


def patch_send_enhanced_wa_reply(w: dict) -> None:
    """
    Incoming-reply path: Parse Enhanced Reply feeds this node with reply_text + wa_phone_id + wa_token.
    Fixes:
    - Fallback phone_number_id + token from Fetch Client Config 1 when $json fields are empty (common cause
      of requests to ...//messages or Bearer-only auth → Graph accepts nothing useful).
    - jsonBody builds payload with inner.body (no adjacent `}}` in the expression). Return a plain object — with
      specifyBody=json, n8n serializes once; returning JSON.stringify(o) double-encodes and Meta gets invalid JSON.
    """
    # Resolve tenant credentials robustly for this branch:
    # Clean Client Config (when present) -> Fetch Client Config 1 -> env override.
    url_expr = (
        "={{ (function(){ "
        "var id=''; "
        "try { id = String($('Clean Client Config').first().json.whatsapp_phone_id || '').trim(); } catch (e) {} "
        "if (!id) { try { var cj=$('Fetch Client Config 1').first().json; var c=Array.isArray(cj)?(cj[0]||{}):(cj||{}); id=String(c.whatsapp_phone_id || '').trim(); } catch (e2) {} } "
        "if (!id) id = String($env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim(); "
        "return 'https://graph.facebook.com/v18.0/' + id + '/messages'; "
        "})() }}"
    )
    auth_expr = (
        "={{ (function(){ "
        "var t=''; "
        "try { t = String($('Clean Client Config').first().json.whatsapp_access_token || '').trim(); } catch (e) {} "
        "if (!t) { try { var cj=$('Fetch Client Config 1').first().json; var c=Array.isArray(cj)?(cj[0]||{}):(cj||{}); t=String(c.whatsapp_access_token || '').trim(); } catch (e2) {} } "
        "if (!t) t = String($env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim(); "
        "t = t.replace(/[\\r\\n\\t \\u00a0]+/g, ''); "
        "return 'Bearer ' + t; "
        "})() }}"
    )
    json_body = (
        "={{ (function(){ "
        "var ext = $('Extract Phone Number').first().json || {}; "
        "var raw = String($json.phone || ext.phone || ext.clean_phone || '').trim(); "
        "var to = raw.replace(/\\D/g, ''); "
        "if (to.length === 10) to = '91' + to; "
        "var msg = String($json.reply_text || '').trim(); "
        "if ($json.suppress_send === true || String($json.suppress_send).toLowerCase() === 'true') "
        "  throw new Error('wa_send_suppressed'); "
        "if (!msg || /^\\[claude_error\\]/i.test(msg) || /\\boverload|overloaded|529\\b/i.test(msg)) "
        "  msg = 'Thank you for your message. I am checking details and will reply in a moment.'; "
        "if (msg.length > 4096) msg = msg.substring(0, 4096); "
        "if (!to) throw new Error('wa_send_missing_to: set phone on lead or Extract Phone Number'); "
        "var inner = {}; inner.body = msg; "
        "var o = {}; o.messaging_product = 'whatsapp'; o.to = to; o.type = 'text'; o.text = inner; "
        "return o; "
        "})() }}"
    )
    for n in w.get("nodes", []):
        if n.get("name") != "Send Enhanced WA Reply":
            continue
        p = n.setdefault("parameters", {})
        p["url"] = url_expr
        p["jsonBody"] = json_body
        p["authentication"] = "none"
        hdrs = p.setdefault("headerParameters", {}).setdefault("parameters", [])
        found = False
        for h in hdrs:
            if isinstance(h, dict) and h.get("name") == "Authorization":
                h["value"] = auth_expr
                found = True
                break
        if not found:
            hdrs.insert(0, {"name": "Authorization", "value": auth_expr})
        return
    raise SystemExit("Send Enhanced WA Reply node not found")


def patch_extract_phone_number(w: dict) -> None:
    """
    WhatsApp Cloud `from` is usually already E.164 without +: e.g. 916265447844 (91 + 10 digits).
    Old logic did: if (!phone.startsWith('+') && /^[6-9]/.test(phone)) phone = '+91' + phone;
    That matches the leading 9 of 9162… and prepends +91 again → 91916265447844. Graph API may return
    a wamid but the message never reaches the real user.
    Only prefix country code when digits are exactly 10 (Indian mobile).
    """
    marker = "[ivvlyn] Only add 91 when exactly 10 Indian mobile digits"
    old = (
        "  phone = String(phone).replace(/^whatsapp:/i, '')\n"
        "    .replace(/[\\s\\-\\(\\)\\[\\]]/g, '');\n"
        "  if (!phone.startsWith('+')\n"
        "    && /^[6-9]/.test(phone)) {\n"
        "    phone = '+91' + phone;\n"
        "  }\n"
        "  const digits = String(phone).replace(/\\D/g, '');\n"
        "  let waTo = digits;\n"
        "  if (waTo.length === 10 && /^[6-9]/.test(waTo)) waTo = '91' + waTo;\n"
        "  results.push({ json: {\n"
        "    clean_phone: phone,\n"
    )
    new = (
        "  phone = String(phone).replace(/^whatsapp:/i, '')\n"
        "    .replace(/[\\s\\-\\(\\)\\[\\]]/g, '');\n"
        f"  // {marker}\n"
        "  let digits = String(phone).replace(/\\D/g, '');\n"
        "  if (digits.length === 10 && /^[6-9]/.test(digits)) {\n"
        "    digits = '91' + digits;\n"
        "  }\n"
        "  const waTo = digits;\n"
        "  const clean_phone = digits.length ? ('+' + digits) : phone;\n"
        "  results.push({ json: {\n"
        "    clean_phone: clean_phone,\n"
    )
    for n in w.get("nodes", []):
        if n.get("name") != "Extract Phone Number":
            continue
        c = n.get("parameters", {}).get("jsCode")
        if not isinstance(c, str):
            raise SystemExit("Extract Phone Number: missing jsCode")
        if marker in c:
            return
        if old not in c:
            raise SystemExit("Extract Phone Number: expected phone normalization block not found")
        n["parameters"]["jsCode"] = c.replace(old, new, 1)
        return
    raise SystemExit("Extract Phone Number node not found")


def patch_client_id_defaults(w: dict) -> None:
    """
    Remove hardcoded tenant UUID defaults from lead-capture path.
    If incoming payload has no client_id, prefer env override (SSP_CLIENT_ID), else keep empty.
    """
    ssp_uuid = "370d4053-be24-4368-8f8b-68d8d9da4b03"
    nld_done = False
    pls_done = False
    for n in w.get("nodes", []):
        nm = n.get("name")
        if nm == "Normalize Lead Data":
            c = n.get("parameters", {}).get("jsCode")
            if not isinstance(c, str):
                raise SystemExit("Normalize Lead Data: missing jsCode")
            new = (
                "client_id: clean(item.client_id || body.client_id || $env.SSP_CLIENT_ID || "
                "$env.CLIENT_ID || '" + ssp_uuid + "'),"
            )
            c = re.sub(r"client_id:\s*clean\([^\n]*\),", new, c, count=1)
            n["parameters"]["jsCode"] = c
            nld_done = True
        elif nm == "Persist Lead - Supabase":
            jb = n.get("parameters", {}).get("jsonBody")
            if not isinstance(jb, str):
                raise SystemExit("Persist Lead - Supabase: missing jsonBody")
            new = (
                "client_id: (($json.client_id || $env.SSP_CLIENT_ID || $env.CLIENT_ID || "
                f"\"{ssp_uuid}\") + \"\").trim(),"
            )
            jb = re.sub(r"client_id:\s*\(\([^\n]*\)\s*\+\s*\"\"\)\.trim\(\),", new, jb, count=1)
            n["parameters"]["jsonBody"] = jb
            pls_done = True

    if not nld_done:
        raise SystemExit("Normalize Lead Data node not found")


def _patch_normalize_city_field(c: str) -> str:
    loc_marker = "[ivvlyn] meta city/location fields"
    if loc_marker in c:
        return c
    return c.replace(
        "      location_preference: item.location_preference ?? null,",
        "      location_preference: clean(item.location_preference || item.city || body.location_preference || body.city || '') || null,\n"
        f"      // {loc_marker}",
        1,
    )


def _patch_normalize_form_id(c: str) -> str:
    form_marker = "[ivvlyn] meta form_id passthrough"
    if form_marker in c:
        return c
    if "form_id:" in c and "meta form_id" in c:
        return c
    needle = "      property_interest: clean(project || item.property_interest || item.ad_project || item.primary_project_name || ''),"
    if needle in c:
        return c.replace(
            needle,
            "      property_interest: clean(item.property_interest || body.property_interest || project || item.ad_project || item.primary_project_name || ''),\n"
            f"      // {form_marker}\n"
            "      form_id: clean(item.form_id || body.form_id || body.extra?.form_id || ''),\n"
            "      form_kind: clean(item.form_kind || body.form_kind || body.extra?.form_kind || ''),\n"
            "      project_slug: clean(item.project_slug || body.project_slug || body.extra?.project_slug || ''),",
            1,
        )
    return c.replace(
        "      message,\n",
        "      message,\n"
        f"      // {form_marker}\n"
        "      form_id: clean(item.form_id || body.form_id || body.extra?.form_id || ''),\n"
        "      form_kind: clean(item.form_kind || body.form_kind || body.extra?.form_kind || ''),\n"
        "      project_slug: clean(item.project_slug || body.project_slug || body.extra?.project_slug || ''),\n",
        1,
    )


def patch_normalize_lead_data_context(w: dict) -> None:
    """
    Ensure Normalize Lead Data reads demo/meta webhook fields for name/project/budget so
    downstream scoring + prompts do not lose ad-selected project context.
    """
    marker = "[ivvlyn] demo/meta context fields"
    for n in w.get("nodes", []):
        if n.get("name") != "Normalize Lead Data":
            continue
        c = (n.get("parameters") or {}).get("jsCode")
        if not isinstance(c, str):
            raise SystemExit("Normalize Lead Data: missing jsCode")
        if marker in c:
            overwrite_marker = "[ivvlyn] meta project overwrite fix"
            if overwrite_marker not in c:
                c = c.replace(
                    "      primary_project_name: clean(item.primary_project_name || item.ad_project || item.property_interest || ''),\n"
                    "      property_interest: clean(item.property_interest || item.ad_project || item.primary_project_name || ''),",
                    f"      // {overwrite_marker}\n"
                    "      primary_project_name: clean(project || item.primary_project_name || item.ad_project || item.property_interest || ''),\n"
                    "      property_interest: clean(project || item.property_interest || item.ad_project || item.primary_project_name || ''),",
                    1,
                )
            n["parameters"]["jsCode"] = _patch_normalize_form_id(_patch_normalize_city_field(c))
            return
        if "const name = clean(" in c:
            c = c.replace(
                "const name = clean(\n"
                "  item.name ||\n"
                "  body.extra?.name ||\n"
                "  body.name ||\n"
                "  item.profile_name ||\n"
                "  'Unknown'\n"
                ") || 'Unknown';",
                "const name = clean(\n"
                "  item.name ||\n"
                "  body.extra?.name ||\n"
                "  body.name ||\n"
                "  body.full_name ||\n"
                "  item.profile_name ||\n"
                "  'Unknown'\n"
                ") || 'Unknown';\n"
                f"// {marker}\n"
                "const project = clean(\n"
                "  item.primary_project_name ||\n"
                "  item.property_interest ||\n"
                "  body.primary_project_name ||\n"
                "  body.property_interest ||\n"
                "  body.project ||\n"
                "  body.extra?.project ||\n"
                "  ''\n"
                ");\n"
                "const budgetVal = clean(\n"
                "  item.extracted_budget ||\n"
                "  item.budget ||\n"
                "  body.extracted_budget ||\n"
                "  body.budget ||\n"
                "  body.extra?.budget ||\n"
                "  ''\n"
                ");",
                1,
            )
        c = c.replace(
            "      budget: item.budget ?? null,",
            "      budget: budgetVal || null,\n"
            "      extracted_budget: budgetVal || null,",
            1,
        )
        c = c.replace(
            "      message,\n",
            "      message,\n"
            "      primary_project_name: project || null,\n"
            "      property_interest: project || null,\n",
            1,
        )
        overwrite_marker = "[ivvlyn] meta project overwrite fix"
        if overwrite_marker not in c:
            c = c.replace(
                "      primary_project_name: clean(item.primary_project_name || item.ad_project || item.property_interest || ''),\n"
                "      property_interest: clean(item.property_interest || item.ad_project || item.primary_project_name || ''),",
                f"      // {overwrite_marker}\n"
                "      primary_project_name: clean(project || item.primary_project_name || item.ad_project || item.property_interest || ''),\n"
                "      property_interest: clean(project || item.property_interest || item.ad_project || item.primary_project_name || ''),",
                1,
            )
        n["parameters"]["jsCode"] = _patch_normalize_form_id(_patch_normalize_city_field(c))
        return
    raise SystemExit("Normalize Lead Data node not found for context patch")
    if not pls_done:
        raise SystemExit("Persist Lead - Supabase node not found")


def patch_get_assigned_salesperson_fallback(w: dict) -> None:
    """
    Use project salesperson from Budget Matcher when available (see patch_new_lead_salesperson_notify).
    """
    path = ROOT / "scripts" / "patch_new_lead_salesperson_notify.py"
    if not path.is_file():
        return
    spec = importlib.util.spec_from_file_location("patch_new_lead_salesperson_notify", path)
    if spec is None or spec.loader is None:
        return
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    mod.patch_get_assigned_salesperson(w)


def patch_edit_fields_defaults(w: dict) -> None:
    """
    Replace old 18A env keys/default name in Edit Fields with SSP/generic env-based values.
    """
    ssp_uuid = "370d4053-be24-4368-8f8b-68d8d9da4b03"
    for n in w.get("nodes", []):
        if n.get("name") != "Edit Fields":
            continue
        assigns = ((n.get("parameters") or {}).get("assignments") or {}).get("assignments") or []
        for a in assigns:
            nm = a.get("name")
            if nm == "client_id":
                a["value"] = (
                    "={{ String($env.SSP_CLIENT_ID || $env.CLIENT_ID || '"
                    + ssp_uuid
                    + "').trim() }}"
                )
            elif nm == "wa_phone_id":
                a["value"] = "={{ String($env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim() }}"
            elif nm == "wa_token":
                a["value"] = "={{ String($env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim() }}"
            elif nm == "client_name":
                # Hardcoded tenant label should match current rollout.
                a["value"] = "Sarthak Singapore Group"
        return
    # Non-fatal: some workflow revisions may not contain this node.
    return


def patch_forward_workflow_urls(w: dict) -> None:
    """HTTP nodes sometimes store stray newlines in url / token fields — breaks requests."""
    for n in w.get("nodes", []):
        if n.get("type") != "n8n-nodes-base.httpRequest":
            continue
        p = n.get("parameters") or {}
        url = p.get("url")
        if isinstance(url, str):
            p["url"] = url.strip()
        qparams = ((p.get("queryParameters") or {}).get("parameters")) or []
        for qp in qparams:
            v = qp.get("value")
            if isinstance(v, str):
                qp["value"] = v.strip()


def strip_for_put(w: dict) -> dict:
    return {
        "name": w["name"],
        "nodes": w["nodes"],
        "connections": w.get("connections"),
        "staticData": w.get("staticData"),
        "settings": {"executionOrder": (w.get("settings") or {}).get("executionOrder", "v1")},
    }


def fix_jsonbody_recursively(obj):
    """Wrap legacy {{ {"messaging_product": ...}} }} with JSON.stringify — keep in sync with fix-n8n-jsonbody-expressions.py"""
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if k == "jsonBody" and isinstance(v, str):
                out[k] = fix_jsonbody_string(v)
            else:
                out[k] = fix_jsonbody_recursively(v)
        return out
    if isinstance(obj, list):
        return [fix_jsonbody_recursively(x) for x in obj]
    return obj


def fix_jsonbody_string(s: str) -> str:
    prefix = "={{ "
    suffix = " }}"
    if not (isinstance(s, str) and s.startswith(prefix) and s.endswith(suffix)):
        return s
    inner = s[len(prefix) : -len(suffix)].strip()
    if not inner.startswith("{") or '"messaging_product"' not in inner:
        return s
    if inner.startswith("JSON.stringify("):
        return s
    return prefix + "JSON.stringify(" + inner + ")" + suffix


def relax_n8n_jsonbody_double_braces(s: str) -> str:
    """
    n8n expression parser treats `}}` as closing `={{ ... }}`, which breaks valid JS like
    JSON.stringify({ text: { body: "x" } }). Space out closing braces: `}})` -> `} } )`.
    Apply to WhatsApp Graph jsonBody strings only.
    """
    if not isinstance(s, str) or "JSON.stringify" not in s:
        return s
    if '"messaging_product"' not in s and "messaging_product" not in s:
        return s
    out = s
    # Repeat: nested closures can leave multiple `}})` clusters
    for _ in range(24):
        nxt = out.replace("}})", "} } )")
        if nxt == out:
            break
        out = nxt
    return out


def fix_jsonbody_pipeline(s: str) -> str:
    s = fix_jsonbody_string(s)
    s = relax_n8n_jsonbody_double_braces(s)
    return s


def walk_jsonbody_pipeline_nodes(w: dict) -> dict:
    """Apply stringify wrap + }} relax to every node's jsonBody (full workflow scan)."""
    for n in w.get("nodes", []):
        params = n.get("parameters")
        if not isinstance(params, dict):
            continue
        jb = params.get("jsonBody")
        if isinstance(jb, str) and jb.strip():
            params["jsonBody"] = fix_jsonbody_pipeline(jb)
    return w


def _repatch_followup_visit_merge_final(w: dict) -> dict:
    """Follow-up + visit merge nodes must emit all items (not $input.first())."""
    path = ROOT / "scripts" / "patch_followup_whatsapp_only.py"
    spec = importlib.util.spec_from_file_location("patch_followup_whatsapp_only", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_followup_whatsapp_only.py")
    followup = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(followup)

    tpl_path = ROOT / "scripts" / "patch_whatsapp_templates.py"
    tpl_spec = importlib.util.spec_from_file_location("patch_whatsapp_templates", tpl_path)
    if tpl_spec is None or tpl_spec.loader is None:
        raise RuntimeError("Cannot load patch_whatsapp_templates.py")
    tpl = importlib.util.module_from_spec(tpl_spec)
    tpl_spec.loader.exec_module(tpl)

    visit_path = ROOT / "scripts" / "patch_visit_manager.py"
    visit_spec = importlib.util.spec_from_file_location("patch_visit_manager", visit_path)
    if visit_spec is None or visit_spec.loader is None:
        raise RuntimeError("Cannot load patch_visit_manager.py")
    visit = importlib.util.module_from_spec(visit_spec)
    visit_spec.loader.exec_module(visit)

    followup.repatch_merge_client_into_lead(w)
    tpl.repatch_visit_merge_client(w)
    visit.repatch_visit_action_calculator(w)
    return w


def _patch_followup_claude_final(w: dict) -> dict:
    """Follow-up Claude prompts must be applied after all other patches (n8n regex-in-expression safe)."""
    path = ROOT / "scripts" / "patch_followup_whatsapp_only.py"
    spec = importlib.util.spec_from_file_location("patch_followup_whatsapp_only", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_followup_whatsapp_only.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.repatch_followup_claude_prompts(w)


def _patch_followup_message_logging(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_followup_message_logging.py"
    spec = importlib.util.spec_from_file_location("patch_followup_message_logging", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_followup_message_logging.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_followup_message_logging(w)


def _patch_run_engines_webhook(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_run_engines_webhook.py"
    spec = importlib.util.spec_from_file_location("patch_run_engines_webhook", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_run_engines_webhook.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_run_engines_webhook(w)


def _patch_incoming_reply_hardening(w: dict) -> dict:
    path = ROOT / "scripts" / "patch_incoming_reply_hardening.py"
    spec = importlib.util.spec_from_file_location("patch_incoming_reply_hardening", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load patch_incoming_reply_hardening.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.patch_incoming_reply_hardening(w)


def main() -> None:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    patch_client_id_defaults(w)
    patch_normalize_lead_data_context(w)
    patch_get_assigned_salesperson_fallback(w)
    patch_edit_fields_defaults(w)
    patch_format_thread_node(w)
    patch_parse_node(w)
    patch_extract_phone_number(w)
    patch_claude_enhanced_node(w)
    patch_connections(w)
    patch_send_brochure_node(w)
    patch_welcome_salutation_prompt(w)
    patch_budget_matcher_project_list(w)
    w = _patch_persist_budget_enrich(w)
    patch_claude_api_generate_message_node(w)
    patch_fetch_projects_client_id(w)
    patch_brochure_on_error(w)
    patch_log_outbound_on_error(w)
    patch_log_outbound_payload(w)
    patch_stage_calculator_brochure_refs(w)
    patch_stage_calculator_fast_visit(w)
    patch_lead_capture_whatsapp_send(w)
    patch_forward_workflow_urls(w)
    w = fix_jsonbody_recursively(w)
    w = walk_jsonbody_pipeline_nodes(w)
    patch_send_enhanced_wa_reply(w)
    w = _patch_interakt_integration(w)
    w = _patch_intro_video_interakt(w)
    w = _patch_vaani_engagement_gate(w)
    w = _patch_ctwa_welcome_resend(w)
    w = _patch_followup_whatsapp_only(w)
    w = _patch_whatsapp_templates(w)
    w = _patch_welcome_first_touch(w)
    w = _patch_site_visit_record(w)
    w = _patch_site_visit_upsert(w)
    w = _patch_visit_map_send(w)
    w = _patch_visit_followup(w)
    w = _patch_visit_manager(w)
    w = _patch_sync_lead_score(w)
    w = _patch_zoho_lead_sync(w)
    import importlib.util
    sp_path = ROOT / "scripts" / "patch_salesperson_from_supabase.py"
    sp_spec = importlib.util.spec_from_file_location("patch_salesperson", sp_path)
    assert sp_spec and sp_spec.loader
    sp_mod = importlib.util.module_from_spec(sp_spec)
    sp_spec.loader.exec_module(sp_mod)
    w = sp_mod.patch_salesperson_from_supabase(w)
    w = _patch_ctwa_production(w)
    w = _patch_location_request(w)
    w = _patch_new_lead_salesperson_notify(w)
    w = _patch_meta_webhook_verify(w)
    w = _patch_message_logging(w)
    w = _patch_interakt_message_logging(w)
    w = _patch_demo_followup_stages(w)
    w = _patch_notify_graph_http(w)
    w = _patch_followup_claude_final(w)
    w = _repatch_followup_visit_merge_final(w)
    w = _patch_followup_message_logging(w)
    wiring_path = ROOT / "scripts" / "patch_workflow_wiring_fixes.py"
    wiring_spec = importlib.util.spec_from_file_location("patch_workflow_wiring_fixes", wiring_path)
    if wiring_spec and wiring_spec.loader:
        wiring_mod = importlib.util.module_from_spec(wiring_spec)
        wiring_spec.loader.exec_module(wiring_mod)
        w = wiring_mod.patch_workflow_wiring_fixes(w)
    w = _patch_run_engines_webhook(w)
    w = _patch_incoming_reply_hardening(w)
    patch_duplicate_code_declarations_final(w)
    slim = strip_for_put(w)
    sys.stdout.write(json.dumps(slim))


if __name__ == "__main__":
    main()
