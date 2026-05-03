# n8n → dashboard WhatsApp forward

Use when **Meta’s webhook points at n8n** (not at this app). Forward inbound messages and delivery statuses so **`/dashboard/conversations`** stays live.

---

## Workflow map (Vaani / Ivvlyn)

| # | Workflow |
|---|----------|
| 0 | Meta webhook / front door |
| 1 | Lead capture |
| 2 | Smart follow-up engine |
| 3 | Incoming reply |
| 4 | Site visit manager |
| 5 | Daily analytics report |
| 6 | Takeover handler |

### Workflow 0 — correct routing (avoid “duplicate lead” on chat replies)

**Bug pattern:** Workflow 0 sends **every** inbound text into **Workflow 1**. Workflow 1’s **“Is duplicate?”** branch is meant for **true duplicate lead submissions** (same person re-submitting a form), not for **existing customers replying on WhatsApp**. If Workflow 1 treats “lead already exists for this phone” as a duplicate, you get **Update duplicate → Notify salesperson — duplicate** even for a normal **“hii”** after Vaani already messaged them.

**Fix (recommended):** After parsing the Meta payload, call the dashboard **read-only router** (same auth as ingest). Branch on `route` **before** executing Workflow 1:

- **`POST`** `https://<your-dashboard>/api/internal/automation/whatsapp-inbound-route`
- **Headers:** `Authorization: Bearer <INTERNAL_INGEST_SECRET>`, `Content-Type: application/json`
- **Body:** either the **raw Meta webhook JSON** (full `object` + `entry`), or flat fields:  
  `{ "whatsapp_phone_id": "<Meta phone_number_id>", "customer_phone": "<messages[0].from>", "event_kind": "message" }`  
  For delivery/read callbacks, raw Meta body returns **`route: "status_only"`** (no lead capture, no duplicate funnel).

**Response fields:**

| `route` | Meaning |
|---------|---------|
| `incoming_reply` | Normalized phone matched a **`leads`** row for this client → run **Workflow 3** only. **Do not** run duplicate-lead notifications. |
| `lead_capture` | No lead for this phone → **Workflow 1**. |
| `status_only` | Status event only → update receipts / internal status path; **do not** route to Lead Capture. |
| `ignored` | No `messages` or `statuses` in payload (safe no-op). |

This uses the same **`normalizePhoneDigits`** + **`resolveLeadIdByCustomerPhone`** logic as **`/api/webhooks/meta`**, so n8n Supabase filters cannot drift (e.g. comparing raw `phone` strings vs `+91` / `91` / spaces).

### Meta retries and “two failures” a second apart

If any node **after** the webhook errors (e.g. **Notify salesperson — duplicate** SMTP/HTTP failure), the workflow run can **fail**. Meta often **retries** the webhook quickly, so you see **two failed executions** within ~1s. **Mitigations:**

1. **Respond to Webhook** — use **“Respond Immediately”** with **200** once the payload is validated, then continue processing on the async branch (so Meta does not wait on notifications).
2. On **notification** nodes: enable **Continue On Fail** (or wrap in an **Error Trigger** / sub-workflow) so a bad email does not fail the whole run.
3. Treat **`duplicate: true`** from **`/api/internal/ingest/whatsapp`** as **success** (already documented below) — same idea: downstream steps must not fail the HTTP response path.

---

**Endpoint:** `POST /api/internal/ingest/whatsapp` on your deployed dashboard origin.

**Auth:** header `Authorization: Bearer <INTERNAL_INGEST_SECRET>` (set in Vercel / `.env.local`).

**Do not** expose `INTERNAL_INGEST_SECRET` in browser code — call only from n8n/server.

---

## Inbound message

Minimal JSON (resolve lead by phone):

```json
{
  "whatsapp_message_id": "wamid.HBgN...",
  "whatsapp_phone_id": "<Meta phone_number_id from webhook>",
  "customer_phone": "+9198xxxxxxxx",
  "text": "Hello",
  "type": "text"
}
```

Or fix client + lead explicitly:

```json
{
  "whatsapp_message_id": "wamid.HBgN...",
  "client_id": "<uuid clients.id>",
  "lead_id": "<text leads.lead_id>",
  "customer_phone": "+9198xxxxxxxx",
  "text": "Hello",
  "type": "text"
}
```

Idempotency matches **`/api/webhooks/meta`**: same WhatsApp id uses keys `wa:msg:<id>` — duplicates return `{ "ok": true, "duplicate": true }`.

---

## Delivery / read status

Forward WhatsApp status callbacks so outbound bubbles update receipts:

```json
{
  "event": "status",
  "whatsapp_message_id": "<Graph outbound message id>",
  "status": "delivered",
  "client_id": "<uuid>"
}
```

Supported `status` values align with Meta (e.g. `sent`, `delivered`, `read`, `failed`). Use **`whatsapp_phone_id`** instead of `client_id` if easier.

---

## n8n wiring (outline)

1. **Webhook** node receives Meta payload (same JSON Meta sends to your URL).
2. **HTTP Request** — POST to `https://<your-domain>/api/internal/ingest/whatsapp`, headers `Authorization: Bearer …`, `Content-Type: application/json`, body mapped from Meta `messages[]` / `statuses[]`.
3. On duplicate (`duplicate: true`), treat as success (Meta retries).

---

## Automation vs human takeover

Downstream rows include **`metadata.lead_mode`** (`ai` \| `human`) and **`metadata.human_takeover_active`** (boolean). When **`leads.mode`** is `human`, branch workflows to **skip auto-replies** and only forward to the dashboard.

See also [`whatsapp-platform-architecture-audit.md`](./whatsapp-platform-architecture-audit.md).

---

## Claude: system prompt only from `clients.system_prompt`

The canonical Vaani instructions live in Supabase on **`clients.system_prompt`** (edited in the dashboard / admin client form). **Do not** duplicate persona, business name, or policy text inside n8n Claude nodes — that drifts from what you see in Supabase and causes wrong-brand replies.

**Supabase node**

- Whatever you call **Fetch Client Config** (e.g. `Fetch Client Config 1`), the request must **`select`** **`system_prompt`** (and usually **`claude_model`**, **`max_tokens`**, WhatsApp fields, etc.).

**Anthropic / HTTP Request body (system field)**

- Set **`system`** to a **single expression** that is only the column value — no string literals before or after.
- Examples (adjust the node name to yours):
  - `={{ $('Fetch Client Config 1').first().json.system_prompt }}`
  - Or, if the current item already carries the merged client row: `={{ $json.system_prompt }}`
- **Avoid:** `Some fixed instructions...\n\n{{ $json.system_prompt }}`, hardcoded `business_name` in `system`, or a “Vaani” blurb in the node. Put all of that in **`clients.system_prompt`** in Supabase instead.

**Empty prompt**

- If `system_prompt` can be null/empty, add an n8n **IF** or **Error** branch after the client fetch, or enforce a non-empty prompt in the dashboard — Claude should not run with an accidental empty `system`.

---

## Troubleshooting API responses

| HTTP | `code` | Meaning |
|------|--------|---------|
| **400** | `client_not_resolved` | Missing / unknown `client_id` or `whatsapp_phone_id`. |
| **404** | `lead_not_found` | No `leads` row for `customer_phone`, or wrong text `lead_id`. Fix CRM phone / pass explicit `lead_id`. |
| **401** | — | Wrong or missing `Authorization: Bearer` (`INTERNAL_INGEST_SECRET`). |

JSON bodies include a **`hint`** string for n8n error branches / logs.
