# Zoho CRM direct bypass — build spec

**Status:** Built (v17) — workflow complete; credentials + Zoho field verification remain before go-live  
**Replaces:** bothooks `sarthakZohoCrmScript29000.php` for Vaani outbound sync  
**Keeps:** Workflow 7 (Zoho poll → Supabase), Workflow 8 (Zoho push → Supabase)

---

## Problem

- bothooks rejects re-signed Interakt payloads → `Invalid webhook signature`
- New projects (Riyasat Mahal, Maharaja, Oracle City) fail Zoho sync
- Site visits never reached Zoho

## Solution

Use **Zoho CRM REST API** (`Leads/upsert`) with OAuth refresh token — already partially built in n8n, re-enabled in v17.

```
Vaani lead / update / site visit
  → Prep Zoho * (build JSON + project + Owner)
  → Zoho CRM - Upsert Lead (auto refresh access token)
  → Patch Lead Zoho ID (Supabase)
  → Prep Zoho Sync Log → sync_logs
```

---

## n8n environment (required)

| Variable | Purpose |
|----------|---------|
| `ZOHO_CLIENT_ID` | OAuth app client id |
| `ZOHO_CLIENT_SECRET` | OAuth app secret |
| `ZOHO_REFRESH_TOKEN` | Long-lived; used to get hourly access tokens **automatically** |
| `ZOHO_ACCESS_TOKEN` | Optional cache; upsert node refreshes if missing |
| `ZOHO_OWNER_BY_PROJECT_JSON` | Optional `{"Singapore Miracle":"zoho_user_id",...}` for auto-assign |
| `ZOHO_CRM_API_DOMAIN` | Default `https://www.zohoapis.in` (India) |
| `ZOHO_ACCOUNTS_DOMAIN` | Default `https://accounts.zoho.in` |

**You do NOT manually OAuth every hour.** Refresh token → access token happens inside `Zoho CRM - Upsert Lead`.

---

## Nodes — reuse vs new

| Node | Action v17 |
|------|------------|
| `Prep Zoho New Lead` | **Rewrite** — shared `zoho_crm_direct.js`, all projects |
| `Prep Zoho Payload` | **Rewrite** — stage/score/budget on update |
| `Prep Zoho Interakt CRM` | **New** — Interakt inbound → CRM (replaces bothooks branch) |
| `Prep Zoho Backfill` | **Update** — shared builder + duplicate_check_fields |
| `Zoho CRM - Upsert Lead` | **Update** — token refresh + upsert |
| `Patch Lead Zoho ID` | **New** — write `leads.zoho_lead_id` |
| `Prep Zoho Site Visit Zoho` | **New** — after site visit booked |
| `Prep Zoho Sync Log` | Keep |
| `Log Zoho Sync Result` | Keep |
| `Prep Zoho Forward` | **Disconnect** (bothooks) |
| `Forward to Zoho` | **Disconnect** (bothooks) |
| `Attach Zoho Signing - Capture` | **Disconnect** |
| `Forward Lead Capture to Zoho` | **Disconnect** |
| `Zoho Manual Backfill` | **Rewrite** → CRM backfill |

---

## Wiring

### New lead
```
Persist Lead - Supabase
  → Prep Zoho New Lead
  → Zoho CRM - Upsert Lead
  → Patch Lead Zoho ID
  → Prep Zoho Sync Log → Log Zoho Sync Result
```

### Every reply (stage/score update)
```
Update Lead - Enhanced
  → Prep Zoho Payload (parallel with Send Enhanced WA Reply)
  → Zoho CRM - Upsert Lead → Patch → Sync Log
```

### Interakt inbound (when webhook re-linked)
```
Parse Interakt Inbound
  → Prep Zoho Interakt CRM (parallel with Vaani gate)
  → Zoho CRM - Upsert Lead → Patch → Sync Log
```

### Site visit booked
```
Create Site Visit Record
  → Prep Zoho Site Visit
  → Zoho CRM - Upsert Lead → Sync Log
```

### Manual backfill
```
POST /webhook/zoho-lead-backfill
  → Prep Zoho Backfill (or CRM prep)
  → Zoho CRM - Upsert Lead
```

---

## Zoho lead fields (upsert)

| API field | Source |
|-----------|--------|
| `Last_Name` / `First_Name` | Lead name |
| `Phone` | E.164 / 91… |
| `Lead_Source` | `ctwa_whatsapp`, `whatsapp_inbound`, `website_form`, … |
| `Project_Interest` | `resolveCtwaProjectDisplay()` |
| `Vaani_Stage` | Supabase stage |
| `Vaani_Score` | Score |
| `Vaani_Status` | cold/warm/hot |
| `Budget` | extracted budget |
| `Configuration` | BHK / config |
| `Description` | Vaani summary + visit notes |
| `Owner` | `{ id }` from `ZOHO_OWNER_BY_PROJECT_JSON` |
| `Salesperson_Name` | Optional custom field — env |
| `Salesperson_Phone` | Optional custom field — env |

Upsert key: `duplicate_check_fields: ["Phone"]`

---

## Salesperson auto-assign

Ivvlyn already maps project → specialist in `SSP_SALESPERSON_BY_SLUG` + Supabase `projects`.

Zoho **Owner** requires Zoho user IDs (not phone). Client must provide once in `ZOHO_OWNER_BY_PROJECT_JSON`. Until set, leads sync without Owner (Zoho default assignment rules may apply).

---

## Inbound Zoho → Ivvlyn (unchanged)

- **Workflow 7:** Poll new Zoho leads → Supabase
- **Workflow 8:** Zoho webhook push → Supabase

These are separate from outbound bypass.

---

## Test plan

1. `python3 scripts/test-zoho-crm-direct.py`
2. `python3 scripts/test-zoho-unified-forward.py` (updated expectations)
3. Manual: `python3 scripts/push_lead_to_zoho_crm.py --project "Riyasat Mahal"`
4. n8n: Persist test lead → check execution on CRM nodes
5. Site visit message → Zoho lead stage + description update

---

## Rollback

Set `ZOHO_USE_DIRECT_CRM=0` and restore bothooks wiring (v16) if needed.

---

## Pre-credential checklist (must confirm before go-live)

| Item | Status | Notes |
|------|--------|-------|
| Workflow wiring (all 5 outbound paths) | Done | Audited on live n8n export |
| Project resolver (all 8 SSP projects) | Done | `ctwa_project_resolve.js` |
| Salesperson name/phone on Zoho payload | Done | `SSP_SALESPERSON_BY_PROJECT` |
| Zoho Owner auto-assign | Needs env | `ZOHO_OWNER_BY_PROJECT_JSON` with Zoho user IDs |
| OAuth credentials | Needs env | `ZOHO_CLIENT_ID`, `SECRET`, `REFRESH_TOKEN` |
| Zoho custom field API names | Verify once | `Vaani_Stage`, `Vaani_Score`, `Vaani_Status`, `Project_Interest`, `Salesperson_Name`, `Salesperson_Phone`, `Site_Visit_Scheduled_At`, `AI_Summary`, `Configuration`, `Budget` |
| Interakt webhook re-link | Pending | Point to `https://n8n.ivvlin.com/webhook/interakt-inbound` |
| Meta leadgen → Zoho | Intentionally off | Meta native CRM handles those leads |
| Inbound Zoho → Supabase (WF 7/8) | Unchanged | Separate from outbound bypass |

---

*Spec version: 1.1 — June 2026*
