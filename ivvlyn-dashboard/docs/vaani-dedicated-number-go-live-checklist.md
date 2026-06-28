# Vaani dedicated number — go-live checklist

**Purpose:** Cut over from CTWA-only Interakt handling to a **new dedicated Vaani WhatsApp number** where Vaani answers **all** inbound (new leads, CTWA, organic, and campaign re-engagement after weeks/months).

**Use when:** Client hands over the new Interakt-connected number (target: go-live day).

**Related docs:**

- [`vaani-ingest-schema-v1.md`](./vaani-ingest-schema-v1.md) — lead payload + source enum
- [`whatsapp-templates-ssp-meta.md`](./whatsapp-templates-ssp-meta.md) — approved templates
- [`n8n-whatsapp-forward.md`](./n8n-whatsapp-forward.md) — Meta → dashboard ingest
- [`enterprise-parity-matrix.md`](./enterprise-parity-matrix.md) — platform capabilities

---

## Architecture at a glance

```
Meta CTWA / campaigns / organic "Hi"
        │
        ▼
Interakt (new Vaani WABA number)
        │  webhook: message_received
        ▼
n8n  POST /webhook/interakt-inbound
        ├─► Supabase leads (vaani_managed=true)  →  Ivvlyn dashboard
        ├─► Zoho bothooks (self-signed + project)  →  Zoho CRM
        └─► Claude Vaani reply → Interakt send API → customer
```

**Key behavior change vs today:**

| Today (old number) | Tomorrow (new Vaani number) |
|--------------------|-----------------------------|
| Only CTWA-prefill / allowlist creates Vaani leads | **Any** message creates or reopens a lead |
| Unknown organic phone → silent (`unknown_phone_not_ctwa`) | Unknown phone → lead + Vaani reply |
| Legacy leads without `vaani_managed` → silent | All leads on this number → `vaani_managed=true` |
| Campaign reply after 1 month → often no Vaani | Existing lead reply → `incoming_reply` (Workflow 3) |

---

## Pre-requisites (before number arrives)

### Access & credentials

- [ ] Interakt account access (admin) for new WABA / number connection
- [ ] n8n access: `https://n8n.ivvlin.com` + API key in `.env.local`
- [ ] Supabase access (SSP `client_id`: `370d4053-be24-4368-8f8b-68d8d9da4b03`)
- [ ] Zoho bothooks contact (for PHP fix on project name field)
- [ ] Meta Business Manager (if CTWA ads will point to new number)

### Code / workflow readiness (Ivvlyn side)

- [ ] Engagement gate patch: `SSP_VAANI_MANAGE_ALL_INBOUND=1` (or dedicated workflow clone) — **not deployed until number is known**
- [ ] `parse-enhanced-reply-minimal.js` URL fix deployed (brochure `?usp=sharing` not split)
- [ ] `patch_zoho_lead_sync.py` v16+ (self-signed `buildInteraktBody`, no silent `Unknown` fallback)
- [ ] Salesperson notify template: `ssp_sales_new_lead_9a`

### Client decisions (confirm in writing)

- [ ] **Old CTWA number:** retire Vaani on it, or keep parallel? (recommend: Vaani only on new number)
- [ ] **Zoho project field:** which CRM field maps to `primary_project_name`?
- [ ] **Site visits in Zoho:** Task, Deal stage, or custom module? (not auto-synced today — see Phase 2)
- [ ] **Intro template** name on new Interakt account (or reuse `ssp_lead_intro_*`)

---

## Day 0 — Interakt setup (new number)

### 1. Connect number in Interakt

- [ ] New WhatsApp Business number registered **only** on Interakt (not also on old Meta app webhook for same line)
- [ ] Number displays correctly in Interakt inbox
- [ ] Approved templates loaded (intro, salesperson alert, follow-ups per [`whatsapp-templates-ssp-meta.md`](./whatsapp-templates-ssp-meta.md))

### 2. Interakt Developer → Webhook

| Setting | Value |
|---------|--------|
| Webhook URL | `https://n8n.ivvlin.com/webhook/interakt-inbound` |
| Events | `message_received` (minimum); add delivery/read events if available |
| Signing secret | Copy to n8n env — **not** the API key |

- [ ] Webhook URL saved and verified (Interakt “test” or manual POST)
- [ ] Signing secret stored securely

### 3. n8n environment variables

Set on n8n host (restart n8n after changes):

```bash
MESSAGING_PROVIDER=interakt
INTERAKT_API_KEY=<new Interakt API key>
INTERAKT_COUNTRY_CODE=+91
INTERAKT_WEBHOOK_SECRET=<Interakt Developer signing secret>
INTERAKT_TEMPLATE_LANG=en

ZOHO_INTERAKT_WEBHOOK_URL=https://bothooks.legal251.in/lgapp/sarthakZohoCrmScript29000.php

# New dedicated Vaani number mode (enable on go-live)
SSP_VAANI_MANAGE_ALL_INBOUND=1

# Templates (confirm names on new account)
SSP_WA_INIT_TEMPLATE_NAME=<intro template name>
SSP_WA_TPL_SALES_NEW_LEAD=ssp_sales_new_lead_9a
```

- [ ] All vars set; n8n restarted
- [ ] `INTERAKT_WEBHOOK_SECRET` verified (not confused with `INTERAKT_API_KEY`)

### 4. Supabase `clients` row (SSP)

Update tenant config for the new display number:

- [ ] `whatsapp_display_number` → `919644326000` (+91 96443 26000, E.164)
- [ ] `whatsapp_enabled` = true
- [ ] Project list / salesperson mapping still correct in Supabase `projects` + assignments

---

## Day 0 — n8n workflow changes

Deploy after number + env are ready:

```bash
cd ivvlyn-dashboard
source .env.local
curl -sS -H "X-N8N-API-KEY: $N8N_API_KEY" \
  "$N8N_BASE_URL/api/v1/workflows/$N8N_WORKFLOW_ID" -o /tmp/wf-live.json
python3 scripts/deploy-natural-vaani-reply.py /tmp/wf-live.json > /tmp/wf-slim-put.json
curl -sS -X PUT \
  -H "X-N8N-API-KEY: $N8N_API_KEY" \
  -H "Content-Type: application/json" \
  -d @/tmp/wf-slim-put.json \
  "$N8N_BASE_URL/api/v1/workflows/$N8N_WORKFLOW_ID"
```

### Engagement gate (critical)

- [ ] `SSP_VAANI_MANAGE_ALL_INBOUND=1` enabled
- [ ] **Vaani Engagement Router** no longer routes unknown phones to `silent`
- [ ] New inbound → `lead_capture` (new) or `incoming_reply` (existing)
- [ ] **Persist Lead** sets `vaani_managed: true` for all leads on this number

### Zoho forward path

- [ ] **Forward to Zoho** uses `buildInteraktBody()` + self-sign when project is known
- [ ] Headers sent: `X-Ivvlyn-Project`, `X-Ivvlyn-Primary-Project-Name`, `X-Ivvlyn-Property-Interest`
- [ ] Raw Interakt forward **not** used as fallback when project is resolved (avoids `Unknown` in Zoho)

### Messaging send path

- [ ] **Send Enhanced WA Reply** uses Interakt API when `MESSAGING_PROVIDER=interakt`
- [ ] Outbound messages logged to Supabase `messages` / `conversations`

---

## Day 0 — Zoho CRM (client / bothooks)

### bothooks PHP (required for correct project name)

Ask client dev to update `sarthakZohoCrmScript29000.php` to read project from **first available**:

1. `data.customer.traits.primary_project_name`
2. `data.customer.traits.project` / `property_interest` / `ad_project`
3. HTTP header `X-Ivvlyn-Primary-Project-Name`

- [ ] Client confirms PHP deployed
- [ ] Test lead in Zoho shows **project name** (not `Unknown`)

### Signing secret alignment

- [ ] `INTERAKT_WEBHOOK_SECRET` in n8n matches what bothooks validates
- [ ] No `Invalid webhook signature` in n8n execution logs for Zoho forward node

### Optional backup (Phase 2)

- [ ] Direct Zoho CRM API via `scripts/push_lead_to_zoho_crm.py` (bypasses bothooks fragility)

---

## Test matrix (run on new number before announcing)

Use a personal test phone (e.g. `6265447844` / `916265447844`). Check n8n execution + dashboard + Zoho after each.

| # | Action | Expected — Ivvlyn | Expected — Zoho | Expected — WhatsApp |
|---|--------|-------------------|-----------------|---------------------|
| 1 | New organic message: `Hi` | New lead, `source=whatsapp_inbound`, `vaani_managed=true` | Lead created with project (or default Miracle if unknown) | Vaani intro + brochure; **full** Drive URL (`?usp=sharing`) |
| 2 | CTWA ad click (prefill message) | `source=ctwa_whatsapp`, correct `primary_project_name` | Lead with **matching** project | Welcome + project-specific brochure |
| 3 | Same phone: `Brochure` again | Same lead row (no duplicate) | Update / no duplicate lead | Short reply; no full re-intro |
| 4 | Same phone: `Rate?` | Stage/scoring updated | No price in Zoho message body | No-price policy + specialist phone |
| 5 | Same phone: `Site visit Sunday` | `site_visits` row in Supabase; stage `site_visit_booked` | *(Phase 2)* Task/deal update | Map + specialist bundle once |
| 6 | Same phone: `Send salesperson number` | Specialist name + phone in reply | — | Correct project salesperson |
| 7 | Duplicate Interakt webhook (same `message_id`) | No duplicate lead / message | No duplicate Zoho lead | Single customer reply |
| 8 | **Campaign simulation:** mark lead old, send template from Interakt, reply `Yes` | `incoming_reply`, thread continues | Activity update acceptable | Contextual Vaani reply (not full intro) |

### Brochure URL regression (must pass)

- [ ] No stray letters after Drive links (`n`, `g`, `a`, `r`, `i`, `n`, `g` on separate lines)
- [ ] URL intact: `https://drive.google.com/file/d/.../view?usp=sharing`

### Dashboard verification

- [ ] Lead in `/dashboard/leads`
- [ ] Thread shows Customer + Vaani messages
- [ ] Lead credits / analytics source bucket correct (`CTWA` vs `WhatsApp`)
- [ ] Salesperson notification template fired on new lead (if configured)

---

## Lead source reference (store exactly)

| Scenario | `source` value | `channel` |
|----------|----------------|-----------|
| CTWA ad click | `ctwa_whatsapp` | `whatsapp` |
| Organic on Vaani number | `whatsapp_inbound` or `interakt_inbound` | `whatsapp` |
| Meta Lead Form | `meta_lead_form` | `facebook` / `instagram` |
| Website form | `website_form` | `website` |

**Rule:** First-touch `source` must **not** be overwritten on later messages.

---

## Re-engagement after campaigns (1+ month later)

How it should work once go-live is correct:

1. Lead exists in Supabase (`vaani_managed=true`) from day 0 or first reply.
2. Interakt broadcast/campaign sent (template).
3. Lead replies weeks later → Interakt `message_received` webhook.
4. n8n finds lead by phone → **`incoming_reply`** (Workflow 3).
5. Claude reads thread → short contextual answer (no mandatory full intro).
6. Zoho: optional message/activity update; project from current conversation context.

- [ ] Verified with test lead backdated or manual stage reset + campaign reply test

---

## Site visits → Zoho (Phase 2 — not automatic today)

**Today:** Site visits persist to Supabase `site_visits` + salesperson WhatsApp notify.

**To add:**

- [ ] n8n node on `site_visit_booked`: forward to Zoho (bothooks event or CRM API)
- [ ] Payload: phone, name, `primary_project_name`, `scheduled_at`, salesperson, map link
- [ ] Client confirms Zoho field mapping (Task / Deal / custom module)

---

## Rollback plan

If go-live fails:

1. Set `SSP_VAANI_MANAGE_ALL_INBOUND=0` (restore CTWA-only gate) **or** point Interakt webhook to maintenance.
2. Disable Vaani auto-reply in n8n (pause **Send Enhanced WA Reply** branch).
3. Human agents handle Interakt inbox manually until fix deployed.
4. Keep Supabase leads — do not delete; mark test leads if needed.

- [ ] Rollback steps documented and tested (pause workflow / env flag)

---

## Post go-live (week 1)

- [ ] Monitor n8n failures: Zoho signature, Interakt send, Claude overload
- [ ] Backfill Zoho leads missing project: `scripts/backfill_zoho_leads.py` / manual backfill
- [ ] Confirm old number behavior (if still live): no double replies from two workflows
- [ ] Document final template names + number in client onboarding notes
- [ ] Train client: campaigns should target leads on **new** number; Vaani handles replies

---

## Quick reference

| Item | Value |
|------|--------|
| n8n base | `https://n8n.ivvlin.com` |
| Interakt inbound webhook | `POST /webhook/interakt-inbound` |
| Lead capture webhook | `POST /webhook/lead-capture` |
| SSP `client_id` | `370d4053-be24-4368-8f8b-68d8d9da4b03` |
| Zoho bothooks URL | `https://bothooks.legal251.in/lgapp/sarthakZohoCrmScript29000.php` |
| Key scripts | `deploy-natural-vaani-reply.py`, `patch_vaani_engagement_gate.py`, `patch_zoho_lead_sync.py` |
| Key n8n nodes | Parse Interakt Inbound, Vaani Engagement Router, Persist Lead, Forward to Zoho, Parse Enhanced Reply, Send Enhanced WA Reply |

---

## Sign-off

| Role | Name | Date | OK |
|------|------|------|-----|
| Ivvlyn engineering | | | ☐ |
| Client (SSP) | | | ☐ |
| Zoho / bothooks dev | | | ☐ |

---

*Checklist version: 1.0 — June 2026. Update when new Vaani number and Interakt account details are confirmed.*
