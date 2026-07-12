#!/usr/bin/env python3
"""
Meta WhatsApp templates + session-window send logic for Vaani.

- 10 approved-template shells (see docs/whatsapp-templates-ssp-meta.md)
- Inside 24h customer-care window: Claude session text (type: text)
- Outside window or Meta Lead Form welcome: type: template with body params

Applied by deploy-natural-vaani-reply.py
"""

from __future__ import annotations

import importlib.util
import json
import re
from pathlib import Path
from typing import Any

_vspec = importlib.util.spec_from_file_location(
    "vaani_voice_js", Path(__file__).resolve().parent / "vaani_voice_js.py"
)
_vmod = importlib.util.module_from_spec(_vspec)
assert _vspec.loader is not None
_vspec.loader.exec_module(_vmod)
VAANI_VOICE_HELPERS_JS = _vmod.VAANI_VOICE_HELPERS_JS

MARKER = "[ivvlyn] wa meta templates v8 meta-unknown-catalog"


def _escape_n8n_regex_backrefs(js: str) -> str:
    """In ={{ }} expressions n8n treats $1 as a variable — double for JS replace backrefs."""
    return re.sub(r"\$(\d)", r"$$\1", js)


def relax_n8n_inner_braces(expr: str) -> str:
    """n8n treats `}}` inside ={{ ... }} as expression end — space them out."""
    prefix = "={{ "
    suffix = " }}"
    if not (isinstance(expr, str) and expr.startswith(prefix) and expr.endswith(suffix)):
        return expr
    inner = expr[len(prefix) : -len(suffix)]
    inner = inner.replace("}}", "} }")
    return prefix + inner + suffix


def _n8n_json_body(inner_js: str) -> str:
    """Wrap send logic; return plain objects (n8n specifyBody=json serializes once)."""
    return relax_n8n_inner_braces(
        "={{ (function(){ "
        + WA_HELPERS_JS
        + inner_js
        + "})() }}"
    )


# Shared JS helpers prepended to every send expression (no adjacent `}}` — breaks n8n parser)
WA_HELPERS_JS = (
    _escape_n8n_regex_backrefs(VAANI_VOICE_HELPERS_JS)
    + "function ivvFirstName(n){var f=toDisplayFirstName(n);return f||'there';} "
    "function ivvPhone(raw){var d=String(raw||'').replace(/\\D/g,'');if(d.length===10)d='91'+d;return d;} "
    "function ivvParseClaude(t){t=String(t||'').trim();try{var m=t.match(/\\{[\\s\\S]*\\}/);"
    "if(m)return JSON.parse(m[0]);}catch(e){}var fb={};fb.session_text=t;fb.params=[];return fb;} "
    "function ivvSessionOpen(lead){if(!lead)return false;"
    "var ts=lead.last_reply_at||lead.last_customer_message_at||'';if(!ts)return false;"
    "var h=(Date.now()-new Date(ts).getTime())/3600000;return h>=0&&h<24;} "
    "function ivvTplEnv(k,f){var v=String($env[k]||'').trim();return v||f;} "
    "function ivvTplLang(){return String($env.INTERAKT_TEMPLATE_LANG||$env.SSP_WA_TEMPLATE_LANG||'en').trim();} "
    "function ivvTplSanitize(v){return String(v==null?'':v).replace(/[\\t\\r\\n]+/g,' ').replace(/ {3,}/g,'  ').trim().substring(0,1024);} "
    "function ivvMetaText(to,body){var inner={};inner.body=String(body||'').substring(0,4096);"
    "var o={};o.messaging_product='whatsapp';o.to=to;o.type='text';o.text=inner;return o;} "
    "function ivvMetaTemplate(to,name,lang,params){var arr=(params||[]).map(function(p){"
    "return{type:'text',text:String(p==null?'':p).substring(0,1024)};});"
    "var langObj={};langObj.code=lang||'en';"
    "var tpl={};tpl.name=name;tpl.language=langObj;"
    "if(arr.length){tpl.components=[{type:'body',parameters:arr}];}"
    "var o={};o.messaging_product='whatsapp';o.to=to;o.type='template';o.template=tpl;return o;} "
    "function ivvFillParams(parsed,defaults){"
    "if(parsed.params&&parsed.params.length>=defaults.length){"
    "return parsed.params.slice(0,defaults.length).map(function(p,i){"
    "return String(p||defaults[i]||'').substring(0,1024);});} "
    "var out=defaults.slice();var s=String(parsed.session_text||'').trim();"
    "if(s&&out.length>1)out[1]=s.substring(0,1024);"
    "return out.map(function(p){return String(p||'').substring(0,1024);});} "
    "function ivvFillTemplateParams(parsed,defaults){"
    "if(parsed.params&&parsed.params.length>=defaults.length){"
    "return parsed.params.slice(0,defaults.length).map(function(p,i){"
    "return String(p||defaults[i]||'').substring(0,1024);});} "
    "return defaults.map(function(p){return String(p||'').substring(0,1024);});} "
    "function ivvInteraktAddr(to){var cc=String($env.INTERAKT_COUNTRY_CODE||'+91').trim();"
    "if(!cc.startsWith('+'))cc='+'+cc.replace(/\\D/g,'');"
    "var local=String(to||'').replace(/\\D/g,'');var ccDigits=cc.replace(/\\D/g,'');"
    "if(local.startsWith(ccDigits)&&local.length>10)local=local.slice(ccDigits.length);"
    "var a={};a.cc=cc;a.local=local;return a;} "
    "function ivvInteraktText(to,body){var a=ivvInteraktAddr(to);"
    "var o={};o.countryCode=a.cc;o.phoneNumber=a.local;o.type='Text';"
    "o.data={message:String(body||'').substring(0,4096)};return o;} "
    "function ivvInteraktTemplate(to,name,lang,params){var a=ivvInteraktAddr(to);"
    "var langCode=String(lang||ivvTplLang()).trim();"
    "var vals=(params||[]).map(function(p){return ivvTplSanitize(p);});"
    "if(!name)throw new Error('wa_interakt_template_name_missing');"
    "if(!vals.length)throw new Error('wa_interakt_template_params_missing');"
    "var tpl={};tpl.name=name;tpl.languageCode=langCode;tpl.bodyValues=vals;"
    "var o={};o.countryCode=a.cc;o.phoneNumber=a.local;o.type='Template';o.template=tpl;return o;} "
    "function ivvFormatIst(iso){var d=new Date(String(iso||''));"
    "if(isNaN(d.getTime()))return String(iso||'');"
    "return new Intl.DateTimeFormat('en-IN',{weekday:'short',day:'numeric',month:'short',"
    "hour:'numeric',minute:'2-digit',hour12:true,timeZone:'Asia/Kolkata'}).format(d)+' IST';} "
    "function ivvIsLeadForm(src){src=String(src||'').toLowerCase();"
    "return src.indexOf('lead_form')>=0||src.indexOf('meta_lead')>=0;} "
    "function ivvIsInboundWa(src){src=String(src||'').toLowerCase();"
    "return src.indexOf('inbound')>=0||src.indexOf('ctwa')>=0;} "
    "function ivvIsRealBrochureUrl(u){u=String(u||'').trim().toLowerCase();"
    "if(!u||u.length<12||!/^https?:\\/\\//.test(u))return false;"
    "if(/example\\.com|example\\.org|placeholder|your[-_ ]?brochure|sample[-_ ]?url|lorem\\.ipsum/.test(u))return false;"
    "return true;} "
    "function ivvBrochureFallback(slug){slug=String(slug||'').toLowerCase();"
    "var m={};"
    "m['singapore-miracle']='https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing';"
    "m['singapore-marina']='https://drive.google.com/file/d/1ktab6kgQSJqD2nFhlKThlQB6p-j7m5YN/view?usp=sharing';"
    "m['singapore-one-street']='https://drive.google.com/file/d/1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW/view?usp=sharing';"
    "m['oracle-city']='https://drive.google.com/file/d/1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM/view?usp=sharing';"
    "m['the-grand-virasat']='https://drive.google.com/file/d/121pY5WL62w4yphKQXbSDdYYi6Aib1m-U/view?usp=sharing';"
    "m['the-grand-riyasat']='https://drive.google.com/file/d/10V0nb7mi9mnvGTpxEMPl3rkB1d-NQzUI/view';"
    "m['king-estate-maharaja']='https://drive.google.com/file/d/1SRzOvboNKWzffp4hXt4gwPgC8s3nYqRJ/view';"
    "m['18th-avenue']='https://lljcjhustpnrnozrlazd.supabase.co/storage/v1/object/public/brochures/18thAvenue%20Bro.pdf';"
    "return m[slug]||'';} "
    "function ivvResolveBrochure(bm){bm=bm||{};var proj=bm.primary_project||{};"
    "var slug=String(proj.name||'').trim().toLowerCase();"
    "var candidates=[bm.primary_brochure_url,bm.alternate_brochure_url,proj.brochure_url,ivvBrochureFallback(slug)];"
    "for(var i=0;i<candidates.length;i++){var u=String(candidates[i]==null?'':candidates[i]).trim();"
    "if(ivvIsRealBrochureUrl(u))return u.substring(0,1024);}return '';} "
    "function ivvWelcomePitch(bm){bm=bm||{};var proj=bm.primary_project||{};"
    "var projectName=String(proj.display_name||bm.primary_project_name||proj.name||'our project').trim();"
    "var loc=String(bm.primary_location_text||proj.location_text||'').trim();"
    "var pitch=String(proj.description||'').trim();"
    "if(!pitch||pitch.length<40){"
    "pitch=projectName+(loc?(' ke paas, '+loc):'')+' — premium project hai Sarthak Singapore Group ka.';"
    "}return String(pitch).substring(0,1024);} "
    "function ivvWelcomeBrochureTemplate(bm){bm=bm||{};"
    "var brochure=ivvResolveBrochure(bm);"
    "if(brochure){"
    "return ('Yeh lo brochure — saari details isme hain: '+brochure).substring(0,1024);"
    "}return 'Main aapko brochure aur project details jaldi share karti hoon.';} "
    "function ivvWelcomeBrochureBlock(bm){bm=bm||{};"
    "var brochure=ivvResolveBrochure(bm);"
    "var tpl=ivvWelcomeBrochureTemplate(bm);"
    "if(brochure){"
    "return (tpl+'\\n\\nKya aap site visit schedule karna chahenge?').substring(0,1024);"
    "}return (tpl+'\\n\\nBudget range kya hai aapka? Site visit schedule karna chahenge?').substring(0,1024);} "
    "function ivvIsBrokerLead(nl,bm){nl=nl||{};bm=bm||{};"
    "var fid=String(nl.form_id||(nl.extra&&nl.extra.form_id)||'').trim();"
    "if(fid==='1545979390490154')return true;"
    "var kind=String(nl.extra&&nl.extra.form_kind||bm.form_kind||nl.form_kind||'').toLowerCase();"
    "if(kind==='brokers')return true;"
    "var slug=String(bm.primary_project&&bm.primary_project.name||bm.project_slug||nl.project_slug||'').toLowerCase();"
    "if(slug==='brokers-form')return true;"
    "var pn=String(nl.primary_project_name||bm.primary_project_name||'').toLowerCase();"
    "return pn.indexOf('broker')>=0;} "
    "function ivvBrokerCatalogPitch(){"
    "return ('SSP ke active projects — Aapke clients ke liye:\\n1) Singapore One Street — LIG Square commercial (showrooms, shops, offices)\\n2) Singapore Marina — Vijay Nagar premium 3 & 4 BHK apartments\\n3) Singapore Miracle — Navlakha mixed-use flats + commercial\\n4) The Grand Virasat — 200-acre plotted township, AB Bypass\\n5) The Grand Riyasat — Super Corridor, 1800 sqft plots (~90% ready)\\n6) King Estate Maharaja — Super Corridor, 1000/1800 sqft plots (~90% ready)\\n7) Singapore Oracle City — Rau Bypass plotted development\\n8) Luxuria — Gari Pipalya affordable plots').substring(0,1024);} "
    "function ivvBrokerCatalogCTA(){"
    "var g='9644324000';try{g=String($env.SSP_GENERAL_SALES_PHONE||'9644324000').replace(/\\D/g,'').slice(-10);}catch(e){}"
    "return ('Jis project par brochure ya site visit chahiye, project ka naam reply karein (jaise Marina / Riyasat / Virasat). Queries: +91 '+g+' / 25000 / 27000 / 29000').substring(0,1024);} "
    "function ivvIsMetaProjectUnresolved(nl,bm){nl=nl||{};bm=bm||{};"
    "if(ivvIsBrokerLead(nl,bm))return false;"
    "var src=String(nl.primary_source||nl.source||'').toLowerCase();"
    "if(src.indexOf('meta_lead')<0&&src.indexOf('lead_form')<0)return false;"
    "if(bm.meta_project_unresolved===true)return true;"
    "if(!bm.primary_project&&!String(bm.primary_project_name||'').trim())return true;"
    "return false;} "
    "function ivvMetaUnknownProjectPitch(){"
    "return ('Aapne Sarthak Singapore Group ka form bhara — dhanyavaad!\\nHamare active projects:\\n1) Singapore One Street — LIG Square commercial (showrooms, shops, offices)\\n2) Singapore Marina — Vijay Nagar premium 3 & 4 BHK\\n3) Singapore Miracle — Navlakha flats + commercial\\n4) The Grand Virasat — AB Bypass plotted township\\n5) The Grand Riyasat — Super Corridor plots (~90% ready)\\n6) King Estate Maharaja — Super Corridor 1000/1800 sqft plots\\n7) Singapore Oracle City — Rau Bypass plots\\n8) Luxuria — Gari Pipalya affordable plots').substring(0,1024);} "
    "function ivvMetaUnknownProjectCTA(){"
    "var g='9644324000';try{g=String($env.SSP_GENERAL_SALES_PHONE||'9644324000').replace(/\\D/g,'').slice(-10);}catch(e){}"
    "return ('Kaunsa project aapko interest karta hai? Project ka naam reply karein (jaise Marina / Riyasat / Miracle). Queries: +91 '+g+' / 25000 / 27000 / 29000').substring(0,1024);} "
)

USE_INTERAKT_JS = (
    "(function(){ "
    "var prov = String($env.MESSAGING_PROVIDER || 'auto').toLowerCase(); "
    "var iKey = String($env.INTERAKT_API_KEY || '').trim(); "
    "if (prov === 'meta') return false; "
    "if (prov === 'interakt') return !!iKey; "
    "return !!iKey; "
    "})()"
)

MERGE_VISIT_CLIENT_JS = (
    f"// {MARKER} merge-all-items v2\n"
    "const visitItems = $('Enrich Visit From Site Visits').all();\n"
    "if (!visitItems.length) return [];\n"
    "const raw = $('Fetch Client Config Visit').first().json || {};\n"
    "const client = Array.isArray(raw) ? (raw[0] || {}) : raw;\n"
    "const interaktKey = String($env.INTERAKT_API_KEY || '').trim();\n"
    "return visitItems.map((item) => {\n"
    "  const lead = item.json || {};\n"
    "  const addr = lead.property_address || lead.property_interest || lead.visit_project_name || '';\n"
    "  const loc = lead.location_preference || '';\n"
    "  const mapsLink = String(lead.visit_maps_link || lead.maps_url || '').trim();\n"
    "  const maps = mapsLink || ('https://maps.google.com/?q=' + encodeURIComponent((addr + ' ' + loc).trim()));\n"
    "  return { json: {\n"
    "    ...lead,\n"
    "    client,\n"
    "    wa_enabled: !!(client.whatsapp_enabled || interaktKey),\n"
    "    wa_phone_id: client.whatsapp_phone_id || String($env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim(),\n"
    "    wa_token: client.whatsapp_access_token || String($env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim(),\n"
    "    maps_url: maps,\n"
    "    msg91_key: client.msg91_auth_key || '',\n"
    "    salesperson: client.salesperson_phone || lead.primary_salesperson_phone || ''\n"
    "  } };\n"
    "});"
)


def _send_expr(
    *,
    lead_node: str,
    phone_field: str = "phone",
    claude_from_input: bool = True,
    claude_node: str | None = None,
    tpl_env: str,
    tpl_default: str,
    defaults_js: str,
    force_template: bool = False,
    interakt_text_only: bool = True,
) -> str:
    """Build n8n jsonBody expression for dual session/template Meta send."""
    force_template_js = "true" if force_template else "false"
    fill_fn = "ivvFillTemplateParams" if force_template else "ivvFillParams"
    if claude_node:
        claude_src = (
            f"String($('{claude_node}').item.json.content && "
            f"$('{claude_node}').item.json.content[0] && "
            f"$('{claude_node}').item.json.content[0].text || '').trim()"
        )
    elif claude_from_input:
        claude_src = (
            "String($json.content && $json.content[0] && $json.content[0].text || '').trim()"
        )
    else:
        claude_src = "''"
    interakt_block = ""
    if interakt_text_only:
        interakt_block = (
            f"if ({USE_INTERAKT_JS}) {{ "
            "var msg = polishVaaniMessage(String(parsed.session_text || claudeRaw || '').trim(), lead.name); "
            "if (!msg && params.length > 1) msg = params.join('\\n\\n'); "
            "if (!msg) throw new Error('wa_interakt_missing_text'); "
            "return ivvInteraktText(to, msg); "
            "} "
        )
    return _n8n_json_body(
        f"var lead = $('{lead_node}').item.json || {{}}; "
        + f"var to = ivvPhone(lead.{phone_field} || lead.phone); "
        + "if (!to) throw new Error('wa_send_missing_phone'); "
        + f"var claudeRaw = {claude_src}; "
        + "var parsed = ivvParseClaude(claudeRaw); "
        + f"var defaults = {defaults_js}; "
        + f"var params = {fill_fn}(parsed, defaults); "
        + f"var tplName = ivvTplEnv('{tpl_env}', '{tpl_default}'); "
        + "var tplLang = ivvTplLang(); "
        + f"var forceTpl = {force_template_js}; "
        + "var useSession = !forceTpl && ivvSessionOpen(lead); "
        + "if (useSession) { "
        + "  var body = polishVaaniMessage(String(parsed.session_text || claudeRaw || '').trim(), lead.name); "
        + "  if (!body) body = params.join('\\n\\n'); "
        + "  if (!body) throw new Error('wa_session_missing_body'); "
        + interakt_block
        + "  return ivvMetaText(to, body); "
        + "} "
        + "if (!tplName) throw new Error('wa_template_name_missing'); "
        + f"if ({USE_INTERAKT_JS}) {{ "
        + "  return ivvInteraktTemplate(to, tplName, tplLang, params); "
        + "} "
        + "return ivvMetaTemplate(to, tplName, tplLang, params); "
    )


def _meta_url_expr(client_node: str = "Merge Client Into Lead") -> str:
    return (
        "={{ (function(){ "
        f"if ({USE_INTERAKT_JS}) return 'https://api.interakt.ai/v1/public/message/'; "
        f"var id = String($('{client_node}').item.json.wa_phone_id || '').trim(); "
        "if (!id) id = String($env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim(); "
        "return 'https://graph.facebook.com/v18.0/' + id + '/messages'; "
        "})() }}"
    )


def _meta_auth_expr(client_node: str = "Merge Client Into Lead") -> str:
    return (
        "={{ (function(){ "
        f"if ({USE_INTERAKT_JS}) return 'Basic ' + String($env.INTERAKT_API_KEY || '').trim().replace(/[\\r\\n\\t ]+/g, ''); "
        f"var t = String($('{client_node}').item.json.wa_token || '').trim(); "
        "if (!t) t = String($env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim(); "
        "return 'Bearer ' + t.replace(/[\\r\\n\\t \\u00a0]+/g, ''); "
        "})() }}"
    )


def _patch_send_node(
    w: dict,
    name: str,
    json_body: str,
    *,
    client_node: str = "Merge Client Into Lead",
) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != name:
            continue
        p = n.setdefault("parameters", {})
        p["method"] = "POST"
        p["url"] = _meta_url_expr(client_node)
        p["authentication"] = "none"
        p["sendQuery"] = False
        p["sendBody"] = True
        p["specifyBody"] = "json"
        p["jsonBody"] = json_body
        hdrs = p.setdefault("headerParameters", {}).setdefault("parameters", [])
        found_ct = found_auth = False
        for h in hdrs:
            if not isinstance(h, dict):
                continue
            if h.get("name") == "Content-Type":
                h["value"] = "application/json"
                found_ct = True
            if h.get("name") == "Authorization":
                h["value"] = _meta_auth_expr(client_node)
                found_auth = True
        if not found_ct:
            hdrs.append({"name": "Content-Type", "value": "application/json"})
        if not found_auth:
            hdrs.insert(0, {"name": "Authorization", "value": _meta_auth_expr(client_node)})
        n["onError"] = "continueRegularOutput"
        return
    raise SystemExit(f"{name} node not found for template patch")


def _patch_welcome_send(w: dict) -> None:
    # Meta Lead Form = both intro + welcome templates (lead never messaged).
    # CTWA / inbound WhatsApp = session text from Claude.
    # After Send Intro Video Link, $json is Graph API response — read prep row explicitly.
    body = _n8n_json_body(
        "var prep = $('Prepare WA Request').first().json || {}; "
        + "var nl = $('Normalize Lead Data').first().json || {}; "
        + "var bm = $('Budget Matcher').first().json || {}; "
        + "var src = String(nl.primary_source || nl.source || prep.source || '').toLowerCase(); "
        + "var isLeadForm = ivvIsLeadForm(src); "
        + "var isInbound = ivvIsInboundWa(src); "
        + "var leadName = String(nl.name || prep.name || '').trim(); "
        + "var to = ivvPhone(prep.wa_to || nl.phone || prep.phone || prep.phone_number); "
        + "if (!to) throw new Error('wa_welcome_missing_phone'); "
        + "var claudeRaw = String(prep.wa_message_text || '').trim(); "
        + "var parsed = ivvParseClaude(claudeRaw); "
        + "var project = String(bm.primary_project_name || nl.primary_project_name || nl.property_interest || prep.ad_project || '').trim(); "
        + "var isBroker = ivvIsBrokerLead(nl, bm); "
        + "var isUnresolved = ivvIsMetaProjectUnresolved(nl, bm); "
        + "if (isLeadForm && isBroker) throw new Error('wa_broker_meta_lead_suppressed'); "
        + "var leadFormDefaults = isBroker "
        + "? [ivvFirstName(leadName), ivvBrokerCatalogPitch(), ivvBrokerCatalogCTA()] "
        + ": isUnresolved "
        + "? [ivvFirstName(leadName), ivvMetaUnknownProjectPitch(), ivvMetaUnknownProjectCTA()] "
        + ": [ivvFirstName(leadName), ivvWelcomePitch(bm), ivvWelcomeBrochureTemplate(bm)]; "
        + "var ctwaDefaults = [ivvFirstName(leadName), project, "
        + "String(parsed.session_text || claudeRaw || 'I would love to share details and arrange a site visit.').substring(0,240)]; "
        + "var defaults = isLeadForm ? leadFormDefaults : ctwaDefaults; "
        + "var params = isLeadForm ? ivvFillTemplateParams(parsed, defaults) : ivvFillParams(parsed, defaults); "
        + "if (isLeadForm && params.length > 2 && !isBroker && !isUnresolved) { "
        + "  var brochureBlock = ivvWelcomeBrochureTemplate(bm); "
        + "  params[2] = ivvTplSanitize(brochureBlock); "
        + "} "
        + "var tplName = ivvTplEnv('SSP_WA_TPL_LEAD_WELCOME', 'ssp_lead_intro_2'); "
        + "var tplLang = ivvTplLang(); "
        + "var useSession = !isLeadForm && (isInbound || ivvSessionOpen(nl) || !!claudeRaw); "
        + f"if ({USE_INTERAKT_JS}) {{ "
        + "  if (useSession) { "
        + "    var msg = String(parsed.session_text || claudeRaw || '').trim(); "
        + "    if (!msg) throw new Error('wa_welcome_interakt_session_missing'); "
        + "    return ivvInteraktText(to, msg); "
        + "  } "
        + "  if (!tplName) throw new Error('wa_welcome_interakt_template_missing'); "
        + "  return ivvInteraktTemplate(to, tplName, tplLang, params); "
        + "} "
        + "if (useSession) { "
        + "  var body = polishVaaniMessage(String(parsed.session_text || claudeRaw || '').trim(), leadName); "
        + "  if (!body) throw new Error('wa_welcome_session_missing'); "
        + "  return ivvMetaText(to, body); "
        + "} "
        + "if (!tplName) throw new Error('wa_welcome_template_missing'); "
        + "return ivvMetaTemplate(to, tplName, tplLang, params); "
    )
    # Must set Interakt URL + Basic auth when INTERAKT_API_KEY is set (lead-capture patch leaves Meta Graph).
    _patch_send_node(w, "Send WhatsApp to Lead", body, client_node="Clean Client Config")


def _patch_claude_prompts_json_hint(w: dict) -> None:
    """Append JSON output hint so template params can be filled outside session window."""
    hint = (
        "\\n\\nOUTPUT FORMAT: Return ONLY valid JSON (no markdown): "
        '{\\"params\\":[...],\\"session_text\\":\\"...full WhatsApp message...\\"}. '
        "params = template variable values in order; session_text = full message if session mode."
    )
    prompt_nodes = {
        "Claude - 24hr Reminder": 3,
        "Claude - 2hr Reminder": 4,
        "Claude - No Show": 2,
        "Claude - Post Visit": 3,
    }
    # Follow-up engine Claude nodes use JSON params (patch_followup_whatsapp_only) — template-only sends.
    # Visit / urgent JSON hints below are for non-follow-up nodes only.
    for n in w.get("nodes", []):
        nm = n.get("name")
        if nm not in prompt_nodes:
            continue
        params = (n.get("parameters") or {}).get("bodyParameters", {}).get("parameters") or []
        for bp in params:
            if bp.get("name") != "messages":
                continue
            val = bp.get("value") or ""
            if MARKER in val:
                continue
            if "Return ONLY valid JSON" in val:
                continue
            # Append hint before closing of prompt string in the expression
            if "Return ONLY the message" in val:
                bp["value"] = val.replace("Return ONLY the message.", hint + '"', 1)
            elif "Return ONLY message" in val:
                bp["value"] = val.replace("Return ONLY message.", hint + '"', 1)
            else:
                bp["value"] = val + hint


def _patch_smart_action_skip_visit(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Smart Action Calculator":
            continue
        c = n.get("parameters", {}).get("jsCode") or ""
        # Normalize previously inserted blocks (older markers may differ across deploys).
        c = re.sub(
            r"\s*// \[ivvlyn\][^\n]*(?:visit engine owns|visit manager owns) booked/completed leads\n"
            r"\s*const visitStage = String\(item\.json\.stage \|\| ''\)\.toLowerCase\(\);\n"
            r"\s*if \(visitStage === 'site_visit_booked' \|\| visitStage === 'site_visit_completed'\) \{\n"
            r"(?:\s*item\.json\.[^\n]+\n)+"
            r"\s*continue;\n"
            r"\s*\}\n\n",
            "\n",
            c,
        )
        c = c.replace(
            "  const visitStage = String(item.json.stage || '').toLowerCase();\n"
            "  if (visitStage === 'site_visit_booked' || visitStage === 'site_visit_completed') {\n"
            "    item.json.action_needed = 'none';\n"
            "    item.json.new_score = score;\n"
            "    item.json.new_status = oldStatus || item.json.status;\n"
            "    item.json.new_step = step;\n"
            "    item.json.old_status = oldStatus;\n"
            "    item.json.notify_owner = false;\n"
            "    item.json.set_cold_locked = false;\n"
            "    continue;\n"
            "  }\n\n",
            "",
        )
        visit_skip = (
            f"  // {MARKER} — visit engine owns booked/completed leads\n"
            "  const visitStage = String(item.json.stage || '').toLowerCase();\n"
            "  if (visitStage === 'site_visit_booked' || visitStage === 'site_visit_completed') {\n"
            "    item.json.action_needed = 'none';\n"
            "    item.json.new_score = score;\n"
            "    item.json.new_status = oldStatus || item.json.status;\n"
            "    item.json.new_step = step;\n"
            "    item.json.old_status = oldStatus;\n"
            "    item.json.notify_owner = false;\n"
            "    item.json.set_cold_locked = false;\n"
            "    continue;\n"
            "  }\n\n"
        )
        c = c.replace(
            "  let actionNeeded = 'none';\n  let newStep = step;\n",
            "  let actionNeeded = 'none';\n  let newStep = step;\n\n" + visit_skip,
            1,
        )
        n["parameters"]["jsCode"] = c
        return


def _patch_visit_merge_client(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Merge Visit Client":
            continue
        n.setdefault("parameters", {})["jsCode"] = MERGE_VISIT_CLIENT_JS
        return


def _patch_read_leads_visit_filter(w: dict) -> None:
    for n in w.get("nodes", []):
        if n.get("name") != "Read Leads - Visit Manager":
            continue
        p = n.setdefault("parameters", {})
        p["url"] = (
            "={{ $env.SUPABASE_URL }}/rest/v1/leads?select=*"
            "&next_follow_up=not.is.null"
            "&stage=in.(site_visit_booked,site_visit_completed)"
            "&cold_locked=eq.false&dnd=eq.false&mode=neq.human"
        )
        return


def _patch_prepare_wa_request(w: dict) -> None:
    """Polish Claude welcome text in Code node (safe for $1 regex — not an n8n expression)."""
    marker = "[ivvlyn] polish wa_message_text in prep"
    polish_line = (
        "wa_message_text: polishVaaniMessage(text, String(lead.name || current.name || '').trim()),"
    )
    old_polish = (
        "wa_message_text: polishVaaniMessage(text, String(lead.name || current.name || '').trim()),"
    )
    intro_helpers = (
        "function ivvStripLeadingGreeting(text,rawName){var t=String(text||'').trim();if(!t)return t;"
        "var first=toDisplayFirstName(rawName);"
        "if(first){var esc=first.replace(/[.*+?^${}()|[\\]\\\\]/g,'\\\\$&');"
        "t=t.replace(new RegExp('^((?:hi|hey|hello|hii|namaste)[!,\\.\\\\s]*)+'+esc+'[!,\\.\\\\s]*','i'),'').trim();}"
        "t=t.replace(/^((?:hi|hey|hello|hii|namaste)[!,\\.\\s]*)+/i,'').trim();return t;} "
        "function ivvPrependVaaniIntro(body,rawName){var b=String(body||'').trim();if(!b)return b;"
        "if(/\\bvaani\\b/i.test(b))return b;"
        "var who=toDisplayFirstName(rawName)||'there';"
        "b=ivvStripLeadingGreeting(b,rawName);"
        "var intro='Hi '+who+'! Main Vaani hoon, Sarthak Singapore Group se.';"
        "return b?intro+'\\n\\n'+b:intro;} "
    )
    ivv_line = (
        "wa_message_text: ivvPrependVaaniIntro(polishVaaniMessage(text, String(lead.name || current.name || '').trim()), String(lead.name || current.name || '').trim()),"
    )
    for n in w.get("nodes", []):
        if n.get("name") != "Prepare WA Request":
            continue
        c = n.get("parameters", {}).get("jsCode") or ""
        if "ivvPrependVaaniIntro" not in c:
            if "function ivvPrependVaaniIntro" not in c:
                if "function polishVaaniMessage" in c:
                    c = c.replace(
                        "function polishVaaniMessage(text,rawName){return fixBadNameGreeting(String(text||''),rawName);} ",
                        "function polishVaaniMessage(text,rawName){return fixBadNameGreeting(String(text||''),rawName);} "
                        + intro_helpers,
                        1,
                    )
                else:
                    start = c.find("const current = ")
                    if start < 0:
                        raise SystemExit("Prepare WA Request: expected `const current =` block")
                    c = VAANI_VOICE_HELPERS_JS + f"\n// {marker}\n" + c[start:]
        if polish_line not in c:
            if ivv_line in c:
                pass  # keep ivvPrependVaaniIntro for welcome message 2
            elif old_polish in c:
                c = c.replace(old_polish, polish_line, 1)
            elif "wa_message_text: text," in c:
                c = c.replace("wa_message_text: text,", polish_line, 1)
            else:
                raise SystemExit("Prepare WA Request: expected wa_message_text field")
        n.setdefault("parameters", {})["jsCode"] = c
        return


def repatch_visit_merge_client(w: dict) -> dict:
    """Force multi-item visit merge — must run last in deploy."""
    _patch_visit_merge_client(w)
    return w


def patch_whatsapp_templates(w: dict) -> dict:
    if MARKER in json.dumps(w.get("nodes", [])[:1] if False else w.get("connections", {})):
        pass  # idempotent via node markers in jsonBody

    _patch_visit_merge_client(w)
    _patch_read_leads_visit_filter(w)
    _patch_smart_action_skip_visit(w)
    _patch_prepare_wa_request(w)
    _patch_welcome_send(w)

    # Follow-up sends — always approved template (Claude fills params only; replies stay free-form)
    _FOLLOWUP_TPL = dict(force_template=True, interakt_text_only=False)
    _patch_send_node(
        w,
        "Send WhatsApp - Properties",
        _send_expr(
            lead_node="Route By Action",
            tpl_env="SSP_WA_TPL_FOLLOWUP_1",
            tpl_default="ssp_followup_properties",
            defaults_js=(
                "[ivvFirstName(lead.name), "
                "'We have premium options in ' + String(lead.location_preference || 'Indore') + "
                "' matching your interest.']"
            ),
            **_FOLLOWUP_TPL,
        ),
    )
    _patch_send_node(
        w,
        "Send WhatsApp - Urgent",
        _send_expr(
            lead_node="Route By Action",
            tpl_env="SSP_WA_TPL_FOLLOWUP_2",
            tpl_default="ssp_followup_urgent",
            defaults_js=(
                "[ivvFirstName(lead.name), "
                "String(lead.property_interest || lead.primary_project_name || 'our project'), "
                "'Limited units available — reply to reserve a visit slot.']"
            ),
            **_FOLLOWUP_TPL,
        ),
    )
    _patch_send_node(
        w,
        "Send WhatsApp - Social Proof",
        _send_expr(
            lead_node="Route By Action",
            tpl_env="SSP_WA_TPL_FOLLOWUP_3",
            tpl_default="ssp_followup_social",
            defaults_js=(
                "[ivvFirstName(lead.name), "
                "'A family recently booked at ' + String(lead.property_interest || 'Singapore Marina') + "
                "' and loved the amenities.']"
            ),
            **_FOLLOWUP_TPL,
        ),
    )
    _patch_send_node(
        w,
        "Send WhatsApp - Email Nudge",
        _send_expr(
            lead_node="Route By Action",
            claude_node="Claude - Email Comparison",
            claude_from_input=False,
            tpl_env="SSP_WA_TPL_FOLLOWUP_4",
            tpl_default="ssp_followup_comparison",
            defaults_js=(
                "[ivvFirstName(lead.name), "
                "'Here is a quick comparison of 3 projects matching your budget — reply for site visit or call.']"
            ),
            **_FOLLOWUP_TPL,
        ),
    )

    # Remove duplicate email nudge from generic block below
    _patch_send_node(
        w,
        "Send WhatsApp - Breakup",
        _send_expr(
            lead_node="Route By Action",
            tpl_env="SSP_WA_TPL_FOLLOWUP_5",
            tpl_default="ssp_followup_breakup",
            defaults_js=(
                "[ivvFirstName(lead.name), "
                "'Take your time — no rush at all.', "
                "String(lead.property_interest || lead.location_preference || 'Indore')]"
            ),
            **_FOLLOWUP_TPL,
        ),
    )

    # Visit sends
    visit_defaults = {
        "Send WhatsApp - 24hr Reminder": (
            "SSP_WA_TPL_VISIT_24H",
            "ssp_visit_reminder_24h",
            "[ivvFirstName(lead.name), "
            "String(lead.visit_project_name || lead.property_interest || lead.primary_project_name || 'the property'), "
            "ivvFormatIst(lead.visit_scheduled_at || lead.next_follow_up || '')]",
        ),
        "Send WhatsApp - 2hr Reminder": (
            "SSP_WA_TPL_VISIT_2H",
            "ssp_visit_reminder_2h",
            "[ivvFirstName(lead.name), "
            "String(lead.visit_project_name || lead.property_interest || lead.primary_project_name || 'the property'), "
            "ivvFormatIst(lead.visit_scheduled_at || lead.next_follow_up || 'today'), "
            "String(lead.visit_maps_link || lead.maps_url || lead.property_address || lead.location_preference || 'See map link')]",
        ),
        "Send WhatsApp - No Show": (
            "SSP_WA_TPL_VISIT_NO_SHOW",
            "ssp_visit_no_show",
            "[ivvFirstName(lead.name), "
            "String(lead.visit_project_name || lead.property_interest || lead.primary_project_name || 'the property')]",
        ),
        "Send WhatsApp - Post Visit": (
            "SSP_WA_TPL_VISIT_POST",
            "ssp_visit_post",
            "[ivvFirstName(lead.name), "
            "String(lead.visit_project_name || lead.property_interest || lead.primary_project_name || 'the property'), "
            "'How did you find the visit? Any questions we can help with?']",
        ),
    }
    for node_name, (env_k, env_d, defaults) in visit_defaults.items():
        _patch_send_node(
            w,
            node_name,
            _send_expr(
                lead_node="Route By Visit Action",
                tpl_env=env_k,
                tpl_default=env_d,
                defaults_js=defaults,
                force_template=True,
                interakt_text_only=False,
            ),
            client_node="Route By Visit Action",
        )
        # Fix visit send URL to use wa_phone_id on lead row
        for n in w.get("nodes", []):
            if n.get("name") != node_name:
                continue
            p = n["parameters"]
            p["url"] = (
                "={{ (function(){ "
                f"if ({USE_INTERAKT_JS}) return 'https://api.interakt.ai/v1/public/message/'; "
                "var id = String($('Route By Visit Action').item.json.wa_phone_id || '').trim(); "
                "if (!id) id = String($env.SSP_WA_PHONE_ID || $env.WA_PHONE_ID || '').trim(); "
                "return 'https://graph.facebook.com/v18.0/' + id + '/messages'; "
                "})() }}"
            )
            p["headerParameters"]["parameters"] = [
                {
                    "name": "Authorization",
                    "value": (
                        "={{ (function(){ "
                        f"if ({USE_INTERAKT_JS}) return 'Basic ' + String($env.INTERAKT_API_KEY || '').trim().replace(/[\\r\\n\\t ]+/g, ''); "
                        "var t = String($('Route By Visit Action').item.json.wa_token || "
                        "$env.SSP_WA_TOKEN || $env.WA_TOKEN || '').trim(); "
                        "return 'Bearer ' + t.replace(/[\\r\\n\\t \\u00a0]+/g, ''); "
                        "})() }}"
                    ),
                },
                {"name": "Content-Type", "value": "application/json"},
            ]

    return w


def main() -> None:
    import sys
    from pathlib import Path

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/wf-live.json")
    w = json.loads(path.read_text(encoding="utf-8"))
    patch_whatsapp_templates(w)
    sys.stdout.write(json.dumps(w))


if __name__ == "__main__":
    main()
