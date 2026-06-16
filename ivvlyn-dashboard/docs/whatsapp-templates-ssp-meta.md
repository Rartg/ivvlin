# SSP Vaani — Meta WhatsApp Templates (copy-paste)

Create every template in **Meta Business Manager → WhatsApp Manager → Message templates**, then sync to **Interakt** (see Part E).

- **Language:** English (`en`) — must match `INTERAKT_TEMPLATE_LANG` / `SSP_WA_TEMPLATE_LANG` exactly
- **Names:** lowercase, underscores — must match **exactly**
- **Meta instant lead form:** **must** use templates `ssp_lead_intro` + `ssp_lead_welcome` (lead has never messaged — session text will fail).
- **CTWA / inbound WhatsApp:** welcome uses **session text**; templates not required while 24h window is open.
- **Salesperson alerts:** always **template** (salespeople rarely have an open 24h window).
- **Follow-ups:** always **approved templates** (Claude fills `{{n}}` variables only). Free-form after lead replies.

---

## Checklist (create all 13)

| # | Template name | When Vaani sends it |
|---|---------------|---------------------|
| 1 | `ssp_lead_intro` | Welcome — message 1 (brand + video) — Meta lead form only |
| 2 | `ssp_lead_welcome` | Welcome — message 2 (property + brochure) |
| 3 | `ssp_followup_properties` | Follow-up step 1 (~4 hours) |
| 4 | `ssp_followup_urgent` | Follow-up step 2 (~24 hours) |
| 5 | `ssp_followup_social` | Follow-up step 3 (~3 days) |
| 6 | `ssp_followup_comparison` | Follow-up step 4 (~5 days) — 3-property comparison |
| 7 | `ssp_followup_breakup` | Follow-up step 5 (~8 days) |
| 8 | `ssp_visit_reminder_24h` | 24 hours before site visit |
| 9 | `ssp_visit_reminder_2h` | ~2 hours before site visit |
| 10 | `ssp_visit_no_show` | 1–3 hours after missed visit |
| 11 | `ssp_visit_post` | ~24 hours after completed visit |
| 12 | `ssp_sales_new_lead` | **Internal** — notify project salesperson on new lead |
| 13 | `ssp_sales_location_request` | **Internal** — notify salesperson when lead asks for location/map |

**n8n env vars (defaults):**

```
SSP_WA_TPL_LEAD_INTRO=ssp_lead_intro
SSP_WA_TPL_LEAD_WELCOME=ssp_lead_welcome
SSP_WA_TPL_FOLLOWUP_1=ssp_followup_properties
SSP_WA_TPL_FOLLOWUP_2=ssp_followup_urgent
SSP_WA_TPL_FOLLOWUP_3=ssp_followup_social
SSP_WA_TPL_FOLLOWUP_4=ssp_followup_comparison
SSP_WA_TPL_FOLLOWUP_5=ssp_followup_breakup
SSP_WA_TPL_VISIT_24H=ssp_visit_reminder_24h
SSP_WA_TPL_VISIT_2H=ssp_visit_reminder_2h
SSP_WA_TPL_VISIT_NO_SHOW=ssp_visit_no_show
SSP_WA_TPL_VISIT_POST=ssp_visit_post
SSP_WA_TPL_SALES_NEW_LEAD=ssp_sales_new_lead
SSP_WA_TPL_SALES_LOCATION=ssp_sales_location_request
SSP_WA_TEMPLATE_LANG=en
INTERAKT_TEMPLATE_LANG=en
```

> **Follow-up engine:** all 5 follow-up steps **always** send approved templates (Interakt `type: Template`). Claude fills `{{1}}`, `{{2}}`, etc. only. When the lead **replies**, Vaani uses free-form session conversation (not these templates).

---

# PART A — WELCOME (2 messages)

Vaani always sends **two WhatsApp bubbles** on first touch:

1. Brand intro + **per-project** YouTube link (`Send Intro Video Link`)
2. Property-specific message (`Send WhatsApp to Lead`)

---

## Meta instant lead form — REQUIRED templates

Leads from **Meta Lead Ads** (`source: meta_lead_form`) have **never messaged your WhatsApp**. Interakt/Meta will **reject** session text (`type: Text`) with *"Customer has not messaged within last 24 hours"*.

You **must** create and approve **both** templates before running lead-form ads:

| Order | Template | What Vaani sends |
|-------|----------|------------------|
| 1st bubble | `ssp_lead_intro` | Namaste + brand line + `{{1}}` = project YouTube URL |
| 2nd bubble | `ssp_lead_welcome` | Hi name + `{{2}}` project pitch + `{{3}}` brochure + question |

**Code:** `patch_intro_video_interakt.py` (intro template) + `patch_whatsapp_templates.py` (welcome template).  
`{{2}}` / `{{3}}` are filled from Supabase project + brochure URL (Budget Matcher).

**CTWA / inbound WhatsApp:** same copy as above but sent as **session text** (no template API) — templates optional while 24h window is open.

---

## 1. `ssp_lead_intro`

| Field | Value |
|-------|-------|
| **Category** | Marketing |
| **Variables** | `{{1}}` = per-project YouTube video URL |
| **Source in code** | `scripts/patch_intro_video_interakt.py` |
| **Required for** | **Meta lead form** (1st WhatsApp bubble). CTWA uses session text with same copy. |

Vaani fills `{{1}}` from Supabase `projects.video_url` for the matched project.

### Per-project video URLs (for Meta sample + live runtime)

| Project | YouTube URL |
|---------|-------------|
| Singapore Miracle | https://youtu.be/-6t81PuwAYw |
| Singapore Marina | https://youtu.be/vuPRnuMkPfw |
| Singapore One Street | https://youtu.be/NKRHTXwnvC0 |
| The Grand Virasat | https://youtu.be/SlyFH5_Ywa8 |
| Singapore Oracle City | https://youtu.be/HVzU7ZxuI4M |
| Luxuria | *(add `video_url` in Supabase when available)* |

### COPY → Meta template body

```
Namaste! 🙏

Welcome to Sarthak Singapore Group — where trust meets excellence.

🎥 {{1}}
```

### COPY → Meta sample values

**{{1}}**
```
https://youtu.be/NKRHTXwnvC0
```

Use the URL for the project you are advertising. Vaani substitutes the correct link per lead at runtime.

### Filled example — Singapore Miracle (lead form)

```
Namaste! 🙏

Welcome to Sarthak Singapore Group — where trust meets excellence.

🎥 https://youtu.be/-6t81PuwAYw
```

---

## 2. `ssp_lead_welcome`

| Field | Value |
|-------|-------|
| **Category** | Marketing |
| **Variables** | `{{1}}` = first name · `{{2}}` = project pitch · `{{3}}` = brochure + question |
| **Source in code** | `scripts/patch_welcome_first_touch.py`, `scripts/patch_whatsapp_templates.py` |
| **Required for** | **Meta lead form** (2nd WhatsApp bubble). CTWA uses session text with same copy. |

Vaani opens every property message with: **Hi {name}! Main Vaani hoon, Sarthak Singapore Group se.**

**Meta lead form:** Vaani builds `{{2}}` and `{{3}}` from Supabase (project description + brochure URL). No free-form Claude text is sent.

### COPY → Meta template body

```
Hi {{1}}! Main Vaani hoon, Sarthak Singapore Group se.

{{2}}

{{3}}
```

### COPY → Meta sample values

**{{1}}** is always the lead's first name (e.g. `Harshit`, `Priya`).

Pick **{{2}}** and **{{3}}** from the project you are running ads for below.  
Vaani fills these automatically from the lead's project + Supabase brochure URL. You only paste them into Meta once for template approval.

---

### All SSP projects — {{2}} and {{3}} to copy

| Ad / form project name | Brochure URL (Supabase) |
|------------------------|-------------------------|
| Singapore Marina | https://drive.google.com/file/d/1ktab6kgQSJqD2nFhlKThlQB6p-j7m5YN/view?usp=sharing |
| Singapore One Street | https://drive.google.com/file/d/1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW/view?usp=sharing |
| Singapore Miracle | https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing |
| The Grand Virasat | https://drive.google.com/file/d/121pY5WL62w4yphKQXbSDdYYi6Aib1m-U/view?usp=sharing |
| Singapore Oracle City | https://drive.google.com/file/d/1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM/view?usp=sharing |
| Luxuria | *(no brochure in DB yet — add `brochure_url` in Supabase, then use block below)* |

---

#### Singapore Marina

**COPY → {{2}}**
```
Singapore Marina ke baare mein details share karti hoon — yeh premium 3 & 4 BHK project Vijay Nagar ke paas, Bombay Hospital ke nazdeek hai. Rooftop amenities aur spacious layouts ke saath complete lifestyle project hai.
```

**COPY → {{3}}**
```
Yeh lo brochure — saari details isme hain:
https://drive.google.com/file/d/1ktab6kgQSJqD2nFhlKThlQB6p-j7m5YN/view?usp=sharing

Kya aap site visit schedule karna chahenge?
```

---

#### Singapore One Street

**COPY → {{2}}**
```
Singapore One Street ke baare mein details share karti hoon — yeh prime commercial & retail project hai, high footfall location par. Shops, showrooms aur offices ke liye strong investment opportunity hai.
```

**COPY → {{3}}**
```
Yeh lo brochure — saari details isme hain:
https://drive.google.com/file/d/1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW/view?usp=sharing

Commercial ya retail mein interest hai? Batayein, main details share karti hoon.
```

---

#### Singapore Miracle

**COPY → {{2}}**
```
Singapore Miracle ke baare mein details share karti hoon — thoughtfully planned residential project hai Indore mein, premium finishes aur smart layouts ke saath everyday convenience ke liye.
```

**COPY → {{3}}**
```
Yeh lo brochure — saari details isme hain:
https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view?usp=sharing

Kya main aapke liye site visit arrange kar doon?
```

---

#### The Grand Virasat

**COPY → {{2}}**
```
The Grand Virasat ke baare mein details share karti hoon — premium residential project hai, modern design aur quality construction ke saath. Family-friendly layout aur amenities ke liye excellent choice hai.
```

**COPY → {{3}}**
```
Yeh lo brochure — saari details isme hain:
https://drive.google.com/file/d/121pY5WL62w4yphKQXbSDdYYi6Aib1m-U/view?usp=sharing

Kaunsa BHK aapke liye suitable rahega — 2, 3 ya 4?
```

---

#### Singapore Oracle City

**COPY → {{2}}**
```
Singapore Oracle City ke baare mein details share karti hoon — thoughtfully planned residential project with premium positioning and modern amenities in Indore.
```

**COPY → {{3}}**
```
Yeh lo brochure — saari details isme hain:
https://drive.google.com/file/d/1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM/view?usp=sharing

Kya aap site visit schedule karna chahenge?
```

---

#### Luxuria

**COPY → {{2}}**
```
Luxuria ke baare mein details share karti hoon — upscale amenities, elegant design aur Sarthak Singapore Group ki trusted quality ke saath premium living ka experience deta hai.
```

**COPY → {{3}}** *(until brochure is uploaded to Supabase)*
```
Main aapko pricing aur floor plans jaldi share karti hoon.

Budget range kya hai aapka? Site visit schedule karna chahenge?
```

**COPY → {{3}}** *(after you add brochure URL in Supabase `projects` table)*
```
Yeh lo brochure — saari details isme hain:
PASTE_LUXURIA_BROCHURE_URL_HERE

Kya aap site visit schedule karna chahenge?
```

---

### Filled example — Singapore Marina

```
Hi Harshit! Main Vaani hoon, Sarthak Singapore Group se.

Singapore Marina ke baare mein details share karti hoon — yeh premium 3 & 4 BHK project Vijay Nagar ke paas, Bombay Hospital ke nazdeek hai. Rooftop amenities aur spacious layouts ke saath complete lifestyle project hai.

Yeh lo brochure — saari details isme hain:
https://drive.google.com/file/d/1ktab6kgQSJqD2nFhlKThlQB6p-j7m5YN/view?usp=sharing

Kya aap site visit schedule karna chahenge?
```

---

# PART B — FOLLOW-UPS (5 messages)

| Step | Template | Timing |
|------|----------|--------|
| 1 | `ssp_followup_properties` | ~4 hours after welcome |
| 2 | `ssp_followup_urgent` | ~24 hours |
| 3 | `ssp_followup_social` | ~3 days |
| 4 | `ssp_followup_comparison` | ~5 days |
| 5 | `ssp_followup_breakup` | ~8 days |

**How it works:** Claude returns JSON `{"params":["...", "..."]}` with values for each `{{n}}` variable. Vaani always sends the fixed Meta/Interakt template shell. After the lead replies, inbound Vaani uses free-form text within the 24h window.

**Source:** `scripts/patch_whatsapp_templates.py` (`force_template=True`) + `scripts/patch_followup_whatsapp_only.py` (Claude param prompts).

---

## 3. `ssp_followup_properties`

| Field | Value |
|-------|-------|
| **Category** | Marketing |
| **Variables** | `{{1}}` = first name · `{{2}}` = property snippet |
| **Used for** | Follow-up step **1** only |

### COPY → Meta template body

```
Hi {{1}},

Hope you are doing well. {{2}}

Would you like to schedule a site visit this weekend? Reply YES and we will confirm a slot.

— Vaani, Sarthak Singapore Group
```

### COPY → Meta sample values

**{{1}}**
```
Harshit
```

**{{2}}**
```
We have premium options in Indore matching your interest in Singapore Marina — 3 & 4 BHK with clubhouse and parking.
```

---

## 4. `ssp_followup_urgent`

| Field | Value |
|-------|-------|
| **Category** | Marketing |
| **Variables** | `{{1}}` = first name · `{{2}}` = project · `{{3}}` = urgency line |

### COPY → Meta template body

```
Hi {{1}},

Quick update on {{2}}: {{3}}

Reply to block a visit slot before units move.

— Vaani
```

### COPY → Meta sample values

**{{1}}**
```
Harshit
```

**{{2}}**
```
Singapore Marina
```

**{{3}}**
```
Limited units available at current launch pricing — several buyers booked visits this week.
```

---

## 5. `ssp_followup_social`

| Field | Value |
|-------|-------|
| **Category** | Marketing |
| **Variables** | `{{1}}` = first name · `{{2}}` = success story |

### COPY → Meta template body

```
Hi {{1}},

Wanted to share a quick success story: {{2}}

Happy to arrange a private showing if you are interested.

— Vaani
```

### COPY → Meta sample values

**{{1}}**
```
Harshit
```

**{{2}}**
```
A family recently booked at Singapore Marina and loved the amenities and location.
```

---

## 6. `ssp_followup_comparison`

| Field | Value |
|-------|-------|
| **Category** | Marketing |
| **Variables** | `{{1}}` = first name · `{{2}}` = 3-property comparison body |
| **Used for** | Follow-up step **4** only |
| **Source in code** | `scripts/patch_followup_whatsapp_only.py` (`Claude - Email Comparison`) |

Claude writes the comparison into `{{2}}` only (up to 1024 chars). Template supplies greeting and closing.

### COPY → Meta template body

```
Hi {{1}},

{{2}}

Reply for a site visit or call when ready.

— Vaani, Sarthak Singapore Group
```

### COPY → Meta sample values

**{{1}}**
```
Harshit
```

**{{2}}**
```
*Singapore Marina* — Vijay Nagar, 3 & 4 BHK from ₹85 Lakh. Rooftop pool, clubhouse, covered parking. EMI approx ₹42,000/mo.

*Singapore Miracle* — Premium finishes, smart layouts, family-friendly. 2 & 3 BHK from ₹55 Lakh. EMI approx ₹28,000/mo.

*The Grand Virasat* — Modern design, quality construction. 3 BHK from ₹72 Lakh. EMI approx ₹36,000/mo.

All three match your Indore budget — reply YES for a site visit this weekend!
```

---

## 7. `ssp_followup_breakup`

| Field | Value |
|-------|-------|
| **Category** | Marketing |
| **Variables** | `{{1}}` = first name · `{{2}}` = soft goodbye · `{{3}}` = project or location |

### COPY → Meta template body

```
Hi {{1}},

No pressure at all — I understand you may be busy. {{2}}

Whenever you are ready to explore {{3}}, we are here. Wishing you the best.

— Vaani
```

### COPY → Meta sample values

**{{1}}**
```
Harshit
```

**{{2}}**
```
Take your time — no rush at all.
```

**{{3}}**
```
Singapore Marina
```

---

# PART C — SITE VISITS (4 messages)

---

## 7. `ssp_visit_reminder_24h`

| Field | Value |
|-------|-------|
| **Category** | Utility |
| **Variables** | `{{1}}` = first name · `{{2}}` = project · `{{3}}` = date & time |

### COPY → Meta template body

```
Hi {{1}},

Reminder: your site visit for {{2}} is scheduled for {{3}}.

Reply YES to confirm or RESCHEDULE for another time.

— Vaani, Sarthak Singapore Group
```

### COPY → Meta sample values

**{{1}}**
```
Harshit
```

**{{2}}**
```
Singapore Marina
```

**{{3}}**
```
Sat, 7 Jun, 11:00 AM IST
```

---

## 8. `ssp_visit_reminder_2h`

| Field | Value |
|-------|-------|
| **Category** | Utility |
| **Variables** | `{{1}}` = first name · `{{2}}` = project · `{{3}}` = time · `{{4}}` = location / map |

### COPY → Meta template body

```
Hi {{1}},

Your visit to {{2}} is in about 2 hours ({{3}}).

Location: {{4}}

See you soon. Reply if you need directions or want to reschedule.

— Vaani
```

### COPY → Meta sample values

**{{1}}**
```
Harshit
```

**{{2}}**
```
Singapore Marina
```

**{{3}}**
```
11:00 AM today
```

**{{4}}**
```
https://maps.google.com/?q=Singapore+Marina+Indore
```

---

## 9. `ssp_visit_no_show`

| Field | Value |
|-------|-------|
| **Category** | Utility |
| **Variables** | `{{1}}` = first name · `{{2}}` = project |

### COPY → Meta template body

```
Hi {{1}},

We missed you at today's visit to {{2}}. No worries at all.

Reply RESCHEDULE and we will find a time that works for you.

— Vaani
```

### COPY → Meta sample values

**{{1}}**
```
Harshit
```

**{{2}}**
```
Singapore Marina
```

---

## 10. `ssp_visit_post`

| Field | Value |
|-------|-------|
| **Category** | Utility |
| **Variables** | `{{1}}` = first name · `{{2}}` = project · `{{3}}` = feedback / next step |

### COPY → Meta template body

```
Hi {{1}},

Thank you for visiting {{2}}. {{3}}

Reply with any questions or if you would like to take the next step.

— Vaani
```

### COPY → Meta sample values

**{{1}}**
```
Harshit
```

**{{2}}**
```
Singapore Marina
```

**{{3}}**
```
How did you find the visit? Any questions we can help with?
```

---

# PART D — SALESPERSON ALERTS (internal, 2 messages)

These go to the **project salesperson's personal WhatsApp** (not the lead). Interakt **requires an approved template** — session text will fail with *"Customer has not messaged within last 24 hours"*.

**Source in code:** `scripts/patch_new_lead_salesperson_notify.py`, `scripts/patch_location_request.py`

---

## 11. `ssp_sales_new_lead`

| Field | Value |
|-------|-------|
| **Category** | Utility |
| **When** | Immediately when a **new** (non-duplicate) lead is captured |
| **Recipient** | `projects.salesperson_phone` for matched project |
| **Variables** | See mapping below — **order must match code** |

### Variable mapping (code → template)

| Var | Vaani fills with |
|-----|------------------|
| `{{1}}` | Project display name (e.g. `Singapore Miracle`) |
| `{{2}}` | Lead name |
| `{{3}}` | Lead phone |
| `{{4}}` | Lead ID |
| `{{5}}` | Source (e.g. `ctwa`, `whatsapp`) |
| `{{6}}` | First message (max 220 chars) |

### COPY → Meta template body

```
🆕 NEW LEAD — {{1}}

Name: {{2}}
Phone: {{3}}
Lead ID: {{4}}
Source: {{5}}
Message: {{6}}

Vaani is sending welcome + brochure now. Please call within 15 minutes!
```

### COPY → Meta sample values

**{{1}}**
```
Singapore Miracle
```

**{{2}}**
```
Rahul Sharma
```

**{{3}}**
```
919876543210
```

**{{4}}**
```
a1b2c3d4-e5f6-7890-abcd-ef1234567890
```

**{{5}}**
```
ctwa
```

**{{6}}**
```
Hi, I want details about 3 BHK in Miracle
```

### Filled example (exactly what Vaani sends)

```
🆕 NEW LEAD — Singapore Miracle

Name: Rahul Sharma
Phone: 919876543210
Lead ID: a1b2c3d4-e5f6-7890-abcd-ef1234567890
Source: ctwa
Message: Hi, I want details about 3 BHK in Miracle

Vaani is sending welcome + brochure now. Please call within 15 minutes!
```

---

## 12. `ssp_sales_location_request`

| Field | Value |
|-------|-------|
| **Category** | Utility |
| **When** | Lead asks for location / map / address |
| **Recipient** | Project salesperson WhatsApp |
| **Variables** | See mapping below |

### Variable mapping (code → template)

| Var | Vaani fills with |
|-----|------------------|
| `{{1}}` | Lead name |
| `{{2}}` | Lead phone |
| `{{3}}` | Project name |
| `{{4}}` | Lead's location-request message (max 200 chars) |
| `{{5}}` | Address text from Supabase (`location_text`) or `—` |
| `{{6}}` | Google Maps link (`map_link`) or `—` |
| `{{7}}` | `Your contact shown to lead: {SP name} — {SP phone}` or `—` if no SP name |

### COPY → Meta template body

```
📍 LOCATION REQUEST

Lead: {{1}}
Phone: {{2}}
Project: {{3}}

Message: {{4}}

Address: {{5}}
Map: {{6}}

Vaani shared map + address with the lead.
{{7}}
```

### COPY → Meta sample values

**{{1}}**
```
Rahul Sharma
```

**{{2}}**
```
919876543210
```

**{{3}}**
```
Singapore Marina
```

**{{4}}**
```
Please share location and google maps link
```

**{{5}}**
```
Vijay Nagar, Near Bombay Hospital, Indore
```

**{{6}}**
```
https://maps.google.com/?q=Singapore+Marina+Indore
```

**{{7}}**
```
Your contact shown to lead: Pooja Joshi — +91 98765 43210
```

### Filled example (exactly what Vaani sends)

```
📍 LOCATION REQUEST

Lead: Rahul Sharma
Phone: 919876543210
Project: Singapore Marina

Message: Please share location and google maps link

Address: Vijay Nagar, Near Bombay Hospital, Indore
Map: https://maps.google.com/?q=Singapore+Marina+Indore

Vaani shared map + address with the lead.
Your contact shown to lead: Pooja Joshi — +91 98765 43210
```

---

# PART E — Set up templates in Interakt

SSP uses **Interakt** as the messaging provider (`MESSAGING_PROVIDER=interakt`). Templates must exist in **Meta** first, then sync to Interakt.

### Step 1 — Create in Meta Business Manager (priority order)

**If you run Meta Lead Ads, create these first** (leads cannot receive WhatsApp without them):

1. `ssp_lead_intro` — intro video bubble
2. `ssp_lead_welcome` — property + brochure bubble
3. `ssp_sales_new_lead` + `ssp_sales_location_request` — salesperson alerts

Then create follow-up and visit templates from the checklist.

1. Open [Meta Business Suite](https://business.facebook.com) → **WhatsApp Manager** → **Message templates**.
2. Click **Create template**.
3. For each template:
   - **Name:** exact lowercase name (e.g. `ssp_lead_intro`)
   - **Category:** Marketing or Utility (as listed per template above)
   - **Language:** English
   - **Body:** copy from the **COPY → Meta template body** block in this doc — variable count and order must match
   - **Samples:** paste sample values for every `{{n}}` variable
4. Submit and wait for **Approved** status (usually minutes to 24h).

### Step 2 — Sync Meta templates into Interakt

1. Log in to [Interakt](https://app.interakt.ai).
2. Go to **Settings** → **WhatsApp** → **Templates** (or **Campaigns → Templates** depending on UI version).
3. Click **Sync templates from Meta** / **Refresh** — approved Meta templates should appear with the same name.
4. Confirm each of the **13 template names** shows status **Approved** in Interakt.
5. If a template is missing: re-check the name spelling in Meta (must be identical) and sync again.

### Step 3 — Configure n8n environment variables

On the n8n workflow (`KJ7xHvkYnMtJ9EKe`), set:

```
MESSAGING_PROVIDER=interakt
INTERAKT_API_KEY=<your Interakt API key>
INTERAKT_COUNTRY_CODE=+91
INTERAKT_TEMPLATE_LANG=en
SSP_WA_TEMPLATE_LANG=en
SSP_WA_TPL_SALES_NEW_LEAD=ssp_sales_new_lead
SSP_WA_TPL_SALES_LOCATION=ssp_sales_location_request
```

Set all other `SSP_WA_TPL_*` vars from the checklist if you rename any template.

**Critical:** `INTERAKT_TEMPLATE_LANG` must match the language code Interakt shows for the template (usually `en`). A mismatch causes *template not found* errors.

### Step 4 — Register salesperson numbers in Interakt (recommended)

For internal alerts to deliver reliably:

1. In Interakt → **Contacts** → add each salesperson phone (`91XXXXXXXXXX` format).
2. Optionally tag them as `salesperson` for your own tracking.
3. Salespeople do **not** need to message first if you use approved templates — that is the whole point of `ssp_sales_new_lead` and `ssp_sales_location_request`.

### Step 5 — Smoke test

1. Send a test CTWA lead on a test number.
2. In n8n execution log, open **Notify Salesperson via WhatsApp** — payload should show:
   ```json
   { "type": "Template", "template": { "name": "ssp_sales_new_lead", "languageCode": "en", "bodyValues": [...] } }
   ```
3. Salesperson should receive the exact filled example from Part D within seconds.
4. If error *template not found*: sync Interakt again or check name/lang.
5. If error *customer not available*: add phone to Interakt contacts or verify `INTERAKT_COUNTRY_CODE`.

### Step 6 — Redeploy workflow (after doc/code updates)

From `ivvlyn-dashboard/`:

```bash
python3 scripts/deploy-natural-vaani-reply.py
```

This applies template-based salesperson notify patches to the live workflow.

---

# PART F — Verification table (doc ↔ code)

| Template | Vars | Code file | Matches doc? |
|----------|------|-----------|--------------|
| `ssp_lead_intro` | 1 (video URL) | `patch_intro_video_interakt.py` | ✅ lead form = template; CTWA = session text |
| `ssp_lead_welcome` | 3 | `patch_whatsapp_templates.py` | ✅ lead form = template; CTWA = session text |
| `ssp_followup_properties` | 2 | `patch_whatsapp_templates.py` | ✅ step 1 — always template |
| `ssp_followup_urgent` | 3 | `patch_whatsapp_templates.py` | ✅ step 2 — always template |
| `ssp_followup_social` | 2 | `patch_whatsapp_templates.py` | ✅ step 3 — always template |
| `ssp_followup_comparison` | 2 | `patch_whatsapp_templates.py` | ✅ step 4 — always template |
| `ssp_followup_breakup` | 3 | `patch_whatsapp_templates.py` | ✅ step 5 — always template |
| `ssp_visit_reminder_24h` | 3 | `patch_whatsapp_templates.py` | ✅ |
| `ssp_visit_reminder_2h` | 4 | `patch_whatsapp_templates.py` | ✅ |
| `ssp_visit_no_show` | 2 | `patch_whatsapp_templates.py` | ✅ |
| `ssp_visit_post` | 3 | `patch_whatsapp_templates.py` | ✅ |
| `ssp_sales_new_lead` | 6 | `patch_new_lead_salesperson_notify.py` | ✅ **new** |
| `ssp_sales_location_request` | 7 | `patch_location_request.py` | ✅ **new** |
| ~~`ssp_followup_email_nudge`~~ | — | *(removed)* | ❌ do not create |

---

## Quick notes

- **Meta lead form:** requires `ssp_lead_intro` + `ssp_lead_welcome` — create before launching lead ads.
- **CTWA / inbound WhatsApp:** welcome bubbles are session text; templates optional while 24h window is open.
- **Follow-up engine:** always sends approved templates; Claude fills variables only. Free-form starts when lead replies.
- **Salesperson alerts:** must use templates on Interakt — prioritize `ssp_sales_new_lead` and `ssp_sales_location_request`.
- **Emojis:** kept where Vaani uses them. Remove from template body if Meta rejects and resubmit.
