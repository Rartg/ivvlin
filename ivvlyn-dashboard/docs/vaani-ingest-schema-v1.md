# Vaani Lead Ingest Schema v1

Reference for onboarding new clients: unified payload shape, source tracking, platform examples, Interakt vs Meta Cloud API, and install validation checklist.

Aligns with:

- n8n **Webhook - Lead Capture** → **Normalize Lead Data** → **Persist Lead - Supabase**
- Dashboard analytics (`acquisitionPlatformLabel` in `src/lib/analytics/chart-enrichment.ts`)
- Optional Interakt as messaging BSP (campaigns + inbox) with Vaani as AI brain

---

## Two event types (do not mix)

| Event | When | Entrypoint |
|-------|------|------------|
| **`lead_capture`** | New person / first touch (form, ad lead, portal, etc.) | `POST …/webhook/lead-capture` |
| **`inbound_message`** | Existing or new person sends WhatsApp/DM | Meta webhook → n8n, Interakt webhook → n8n, or `POST /api/internal/ingest/whatsapp` |

**First-touch rule:** set `source` on `lead_capture`. Later messages must **not** overwrite first-touch source; append new touches to `sources` / history if needed.

See also: `docs/n8n-whatsapp-forward.md` for reply routing vs lead capture.

---

## Canonical payload (`lead_capture`)

Send this shape to **`/webhook/lead-capture`** (or map to it inside n8n before **Normalize Lead Data**).

```json
{
  "event": "lead_capture",
  "schema_version": "1.0",

  "client_id": "370d4053-be24-4368-8f8b-68d8d9da4b03",

  "lead_id": "",
  "name": "Harshit Divekar",
  "full_name": "Harshit Divekar",
  "phone": "6265447844",
  "phone_number": "6265447844",
  "email": "user@example.com",

  "message": "Interested in Singapore One Street",
  "text": "Interested in Singapore One Street",

  "source": "meta_lead_form",
  "channel": "facebook",

  "primary_project_name": "singapore-one-street",
  "project": "singapore one street",
  "property_interest": "commercial",
  "budget": "1.2 cr",
  "extracted_budget": "1.2 cr",

  "campaign": "may-campaign-01",
  "ad_id": "123456789",
  "adset_id": "",
  "form_id": "",

  "utm_source": "",
  "utm_medium": "",
  "utm_campaign": "",

  "instagram_psid": "",
  "facebook_psid": "",

  "timestamp": "2026-05-29T10:00:00.000Z",

  "extra": {
    "raw_platform": "meta",
    "interakt_contact_id": "",
    "referrer_url": ""
  }
}
```

### Required fields (minimum)

| Field | Type | Rule |
|-------|------|------|
| `event` | string | `"lead_capture"` |
| `client_id` | uuid | Tenant (`clients.id`) |
| `phone` or `phone_number` | string | 10 digits or E.164; workflow normalizes to `91…` |
| `name` or `full_name` | string | Display name |
| `source` | enum | See **Source enum** below (snake_case only) |
| `channel` | enum | `whatsapp` \| `facebook` \| `instagram` \| `website` \| `sms` \| `email` |

### Strongly recommended

| Field | Why |
|-------|-----|
| `message` / `text` | Vaani intro + scoring (**Normalize Lead Data**) |
| `email` | CRM / email branch |
| `project` / `property_interest` / `primary_project_name` | Budget Matcher + brochure |
| `budget` / `extracted_budget` | Project match |
| `campaign`, `ad_id`, `form_id` | Attribution in admin |
| `timestamp` | Analytics by day |

**Normalize Lead Data** reads: `body.name`, `body.full_name`, `body.phone`, `body.message`, `body.project`, `body.property_interest`, `body.budget`, `body.extra.*`, and top-level mirrors (`item.name`, `item.phone`, etc.).

---

## Source enum (store exactly)

Use **one** canonical value per platform. Dashboard groups them via `acquisitionPlatformLabel()`.

| `source` value | UI label | Typical `channel` |
|----------------|----------|-------------------|
| `meta_lead_form` | Meta ads | `facebook` or `instagram` |
| `ctwa_whatsapp` | CTWA | `whatsapp` |
| `meta_whatsapp` | WhatsApp | `whatsapp` |
| `website_form` | Website | `website` |
| `google_ads` | Website | `website` |
| `magicbricks` | Magicbricks | `whatsapp` or `website` |
| `99acres` | Other (portal name) | `whatsapp` |
| `housing` | Other | `whatsapp` |
| `instagram_dm` | Instagram | `instagram` |
| `facebook_dm` | Facebook | `facebook` |
| `whatsapp_inbound` | WhatsApp | `whatsapp` |
| `interakt_inbound` | WhatsApp | `whatsapp` |
| `crm_import` | Other | `whatsapp` |
| `zoho_sync` | Other | `whatsapp` |
| `manual` | Other | `whatsapp` |
| `referral` | Other | `whatsapp` |

**Do not** send free-text in `source` (e.g. `"Meta Ads"`, `"from facebook"`). Only enum values above.

---

## Persist to Supabase (`leads`)

After n8n **Persist Lead - Supabase**:

| Payload field | DB / app field |
|---------------|----------------|
| `source` | `source`, `primary_source` (if column exists) |
| `channel` | `channel`, `preferred_channel` |
| `message` | `message` |
| `project` / `property_interest` | `property_interest`, project fields |
| `client_id` | `client_id` |
| phone (normalized) | `phone` |
| — | `lead_id` text (`L-xxxxx`) from workflow |

Dashboard reads `primary_source` + `source` + `channel` for charts (`/dashboard/analytics`, home lead sources).

**Duplicate rule:** same phone + same `client_id` → keep original `source`; optionally append to `sources` / `all_sources`.

---

## Platform-specific examples

### 1) Meta Lead Ads (instant form)

```json
{
  "event": "lead_capture",
  "client_id": "<uuid>",
  "name": "Harshit Divekar",
  "phone": "6265447844",
  "email": "user@example.com",
  "message": "Interested in Singapore One Street",
  "source": "meta_lead_form",
  "channel": "facebook",
  "project": "singapore one street",
  "property_interest": "commercial",
  "campaign": "ssp-may-2026",
  "form_id": "<meta_form_id>",
  "ad_id": "<meta_ad_id>",
  "timestamp": "2026-05-29T10:00:00.000Z"
}
```

**Install:** Meta Lead Ads webhook → n8n (map fields) → `lead-capture`. Independent of Interakt messaging number.

**Webhook verify (VPS Docker n8n):**

| Meta App field | Value |
|----------------|--------|
| Callback URL | `https://n8n.ivvlin.com/webhook/meta-webhook` |
| Verify token | Same as `META_VERIFY_TOKEN` in n8n Docker `.env` (e.g. `ivvlin_meta_verify_2026`) |

n8n env on VPS (restart container after edit): `META_VERIFY_TOKEN`, `META_APP_SECRET`, `META_PAGE_ACCESS_TOKEN`, `META_APP_ID`.

Verification is a one-time Meta UI step — **no workflow change needed after verify**.

**Leadgen flow (built in n8n):** `leadgen` webhook → Graph API `/{leadgen_id}` → `POST /webhook/lead-capture` with `source=meta_lead_form`.

---

### 2) CTWA (Click to WhatsApp ad)

**Optional row when ad clicked / first message:**

```json
{
  "event": "lead_capture",
  "client_id": "<uuid>",
  "name": "Lead",
  "phone": "6265447844",
  "message": "Hi, I saw your ad",
  "source": "ctwa_whatsapp",
  "channel": "whatsapp",
  "campaign": "<campaign>",
  "ad_id": "<ad_id>",
  "timestamp": "2026-05-29T10:00:00.000Z"
}
```

If referral metadata in Interakt/Meta payload confirms CTWA, use `source: "ctwa_whatsapp"` on first touch only.

---

### 3) Meta Cloud API (direct Vaani number)

**Inbound WhatsApp (reply path)** — forward to dashboard when Meta webhook is on n8n:

```json
{
  "event": "message",
  "whatsapp_message_id": "wamid.xxx",
  "client_id": "<uuid>",
  "lead_id": "L-123456",
  "customer_phone": "916265447844",
  "text": "Showroom details?",
  "type": "text"
}
```

`POST /api/internal/ingest/whatsapp` (see `docs/n8n-whatsapp-forward.md`).

**New unknown number** on Meta webhook → create lead with:

```json
"source": "meta_whatsapp",
"channel": "whatsapp"
```

---

### 4) Interakt

**Webhook URL (paste in Interakt → Settings → Developer):**

```
POST https://<n8n-host>/webhook/interakt-inbound
```

**Middleware (Option A):** n8n receives the single Interakt webhook, forwards the **raw payload** + `Interakt-Signature` header to Zoho (`ZOHO_INTERAKT_WEBHOOK_URL`, default `https://bothooks.legal251.in/lgapp/sarthakZohoCrmScript29000.php`), then runs the Vaani path. CTWA / `vaani_managed` gate unchanged.

**n8n env:** `INTERAKT_API_KEY`, `INTERAKT_COUNTRY_CODE` (default `+91`), `MESSAGING_PROVIDER=interakt` (or `auto` when key is set), `ZOHO_INTERAKT_WEBHOOK_URL`.

**SSP Vaani WhatsApp display number (Supabase `clients.whatsapp_display_number`):** `919644329000` (+91 96443 29000). With Interakt, the live send/receive number is whichever WABA is connected in their Interakt account — must match this line after cutover.

**New lead / first contact (Interakt webhook → n8n):**

```json
{
  "event": "lead_capture",
  "client_id": "<uuid>",
  "name": "Harshit Divekar",
  "phone": "916265447844",
  "message": "Hi",
  "source": "interakt_inbound",
  "channel": "whatsapp",
  "extra": {
    "interakt_contact_id": "<id>",
    "interakt_event": "message_received"
  },
  "timestamp": "2026-05-29T10:00:00.000Z"
}
```

Use `source: "ctwa_whatsapp"` when Interakt/Meta referral data confirms CTWA.

**Outbound:** Vaani/n8n calls Interakt send-message API after Claude; not part of `lead_capture`.

---

### 5) Website / landing page

```json
{
  "event": "lead_capture",
  "client_id": "<uuid>",
  "name": "Harshit Divekar",
  "phone": "6265447844",
  "email": "user@example.com",
  "message": "Want brochure",
  "source": "website_form",
  "channel": "website",
  "project": "singapore one street",
  "utm_source": "google",
  "utm_medium": "cpc",
  "utm_campaign": "brand-search",
  "extra": { "referrer_url": "https://client.com/landing" }
}
```

---

### 6) Portals (Magicbricks, 99acres, Housing)

```json
{
  "event": "lead_capture",
  "client_id": "<uuid>",
  "name": "Lead",
  "phone": "9876543210",
  "message": "2 BHK inquiry",
  "source": "magicbricks",
  "channel": "whatsapp",
  "project": "singapore marina"
}
```

Use `99acres` or `housing` as `source` when applicable.

---

### 7) Instagram / Facebook DM

```json
{
  "event": "lead_capture",
  "client_id": "<uuid>",
  "name": "Lead",
  "message": "Price?",
  "source": "instagram_dm",
  "channel": "instagram",
  "instagram_psid": "<psid>"
}
```

---

### 8) CRM / Zoho / manual import

```json
{
  "event": "lead_capture",
  "client_id": "<uuid>",
  "name": "Lead",
  "phone": "9876543210",
  "message": "Imported from Zoho",
  "source": "zoho_sync",
  "channel": "whatsapp",
  "extra": { "zoho_lead_id": "..." }
}
```

---

## Meta Cloud API vs Interakt (install reference)

| | **Meta Cloud API (direct)** | **Interakt** |
|---|---------------------------|--------------|
| What it is | Your Meta app + your webhook (n8n) | Platform on top of WhatsApp Business API |
| Who owns the pipe | You | Interakt (you integrate via their API/webhooks) |
| Good for | Full control, single n8n path | Client campaigns, team inbox, less Meta dev work |
| Under the hood | WhatsApp Business Platform | Same — not a separate channel |

**Same number on both:** generally **no** — one business number is usually registered to one API provider at a time. Moving the number to Interakt means WhatsApp message webhooks go to Interakt first; Vaani must consume **Interakt webhooks/API**, not only the old Meta app webhook.

**Meta Lead Ads:** still works via Meta Lead Ads webhook → your n8n → `lead-capture` (independent of who owns the WhatsApp number).

**Normal WhatsApp on phone:** API-registered numbers (direct or via Interakt) are not personal WhatsApp accounts; Interakt provides agent inbox UI instead.

### Recommended architecture (Interakt client)

```
Meta Lead Ads ──────────────► n8n lead-capture ──► Supabase leads (source=meta_lead_form)
Website form ─────────────────┘
                                    │
                                    ▼
                              Vaani AI reply
                                    │
Interakt (client number) ◄── send API ────┘
      │
      └── webhook inbound ──► n8n (source=interakt_inbound or ctwa_whatsapp)
```

---

## n8n mapping cheat sheet (Normalize Lead Data)

| Incoming (any platform) | Set before Normalize |
|-------------------------|----------------------|
| Meta form `full_name` | `name`, `full_name` |
| Meta form `phone_number` | `phone`, `phone_number` |
| Custom project field | `project`, `property_interest`, `primary_project_name` |
| Platform identifier | `source` (enum only) |
| IG / FB / WA | `channel` |
| Ad metadata | `campaign`, `body.extra.*` |

---

## New client install checklist

Run for every tenant before go-live.

### Access & config

- [ ] `clients.id` (UUID) created; `client_id` in all payloads
- [ ] Meta: Business Manager, ad account, Lead Ads form webhook (if used)
- [ ] WhatsApp: either direct Cloud API **or** Interakt connected number (not both as primary for same number)
- [ ] Interakt API key + inbound webhook URL (if Interakt)
- [ ] n8n env: `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, tenant `client_id`, `META_VERIFY_TOKEN` (matches Meta webhook verify token)

### Source tracking tests

- [ ] **Meta Lead Form** test → `source=meta_lead_form`, correct `channel`
- [ ] **CTWA** test → `source=ctwa_whatsapp`
- [ ] **Website form** test → `source=website_form`, UTMs stored if provided
- [ ] **Organic WhatsApp** test → `source=whatsapp_inbound` or `interakt_inbound`
- [ ] **Portal** test (if applicable) → `magicbricks` / `99acres` / `housing`

### Workflow behavior

- [ ] New phone → full welcome (video + intro + brochure when configured)
- [ ] Duplicate phone → no duplicate welcome spam; **source not overwritten**
- [ ] Reply on existing lead → **Workflow 3** (incoming reply), not duplicate-lead branch
- [ ] `project` / `property_interest` → correct project + brochure in intro

### Dashboard verification

- [ ] Lead appears in `/dashboard/leads`
- [ ] **Lead credits** (monthly count from `leads.created_at`) updates
- [ ] **Analytics → Lead sources** shows Meta ads / CTWA / Website (not all Other)
- [ ] **Lead volume** chart reflects test days
- [ ] Notifications bell shows new lead activity (if configured)

### Messaging

- [ ] Outbound intro delivered (Meta direct or Interakt send API)
- [ ] Inbound reply reaches Vaani and gets AI response
- [ ] Delivery/status events logged (if forward path enabled)

### Ops

- [ ] Idempotency: duplicate Meta/Interakt webhooks do not double-count leads
- [ ] Error alerts on failed Supabase persist or send failures
- [ ] Document client’s `source` enum usage in onboarding notes

---

## Related docs

- `docs/n8n-whatsapp-forward.md` — Meta → n8n → dashboard ingest
- `docs/supabase-rolled-out-schema.md` — `leads`, `conversations`, join rules
- `src/lib/analytics/chart-enrichment.ts` — `acquisitionPlatformLabel()`
- `src/app/api/demo/live-capture/route.ts` — demo payload reference for Meta/CTWA

---

*Schema version: 1.0 — May 2026*
