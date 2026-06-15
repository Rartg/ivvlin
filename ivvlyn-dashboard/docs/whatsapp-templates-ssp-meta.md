# SSP Vaani — Meta WhatsApp Templates (copy-paste)

Create every template in **Meta Business Manager → WhatsApp Manager → Message templates**.

- **Language:** English (`en`)
- **Names:** lowercase, underscores — must match **exactly**
- **Meta lead forms:** welcome = **2 templates** (intro, then property). Both required — lead has not messaged you yet.
- **Follow-ups / visits:** template used when lead is **outside the 24h reply window**; otherwise Vaani sends Claude free text.

---

## Checklist (create all 11)

| # | Template name | When Vaani sends it |
|---|---------------|---------------------|
| 1 | `ssp_lead_intro` | Welcome — message 1 (brand + video) |
| 2 | `ssp_lead_welcome` | Welcome — message 2 (property + brochure) |
| 3 | `ssp_followup_properties` | Follow-up step 1 (~4 hours) |
| 4 | `ssp_followup_urgent` | Follow-up step 2 (~24 hours) |
| 5 | `ssp_followup_social` | Follow-up step 3 (~3 days) |
| 6 | `ssp_followup_email_nudge` | Follow-up step 4 (~5 days, after email) |
| 7 | `ssp_followup_breakup` | Follow-up step 5 (~8 days) |
| 8 | `ssp_visit_reminder_24h` | 24 hours before site visit |
| 9 | `ssp_visit_reminder_2h` | ~2 hours before site visit |
| 10 | `ssp_visit_no_show` | 1–3 hours after missed visit |
| 11 | `ssp_visit_post` | ~24 hours after completed visit |

**n8n env vars (defaults):**

```
SSP_WA_TPL_LEAD_INTRO=ssp_lead_intro
SSP_WA_TPL_LEAD_WELCOME=ssp_lead_welcome
SSP_WA_TPL_FOLLOWUP_1=ssp_followup_properties
SSP_WA_TPL_FOLLOWUP_2=ssp_followup_urgent
SSP_WA_TPL_FOLLOWUP_3=ssp_followup_social
SSP_WA_TPL_FOLLOWUP_4=ssp_followup_email_nudge
SSP_WA_TPL_FOLLOWUP_5=ssp_followup_breakup
SSP_WA_TPL_VISIT_24H=ssp_visit_reminder_24h
SSP_WA_TPL_VISIT_2H=ssp_visit_reminder_2h
SSP_WA_TPL_VISIT_NO_SHOW=ssp_visit_no_show
SSP_WA_TPL_VISIT_POST=ssp_visit_post
SSP_WA_TEMPLATE_LANG=en
```

---

# PART A — WELCOME (2 messages)

Vaani always sends **two WhatsApp bubbles** on first touch:

1. Fixed brand intro + YouTube link (`Send Intro Video Link`)
2. Property-specific message from Vaani (`Send WhatsApp to Lead`)

---

## 1. `ssp_lead_intro`

| Field | Value |
|-------|-------|
| **Category** | Marketing |
| **Variables** | None |
| **Source in code** | `scripts/patch_message_logging.py` |

### COPY → Meta template body

```
Namaste! 🙏

Welcome to Sarthak Singapore Group — where trust meets excellence.

🎥 https://youtu.be/NKRHTXwnvC0?si=beAcNthc0L5n0F8X
```

No sample values needed (static message).

---

## 2. `ssp_lead_welcome`

| Field | Value |
|-------|-------|
| **Category** | Marketing |
| **Variables** | `{{1}}` = first name · `{{2}}` = project pitch · `{{3}}` = brochure + question |
| **Source in code** | `scripts/patch_welcome_first_touch.py` (Claude + fallback) |

Vaani opens every property message with: **Hi {name}! Main Vaani hoon, Sarthak Singapore Group se.**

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
| Luxuria | *(no brochure in DB yet — add `brochure_url` in Supabase, then use block below)* |
| ~~Singapore Oracle City~~ | Legacy — deactivated for new ads; use **Luxuria** instead |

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
| 4 | `ssp_followup_email_nudge` | ~5 days (with email) |
| 5 | `ssp_followup_breakup` | ~8 days |

Outside 24h window → template below. Inside 24h → Claude writes the full message.

---

## 3. `ssp_followup_properties`

| Field | Value |
|-------|-------|
| **Category** | Marketing |
| **Variables** | `{{1}}` = first name · `{{2}}` = property snippet |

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

## 6. `ssp_followup_email_nudge`

| Field | Value |
|-------|-------|
| **Category** | Utility |
| **Variables** | `{{1}}` = first name · `{{2}}` = email subject |
| **Source in code** | `scripts/patch_followup_whatsapp_only.py` (`Build Email WA Nudge`) |

### COPY → Meta template body

```
Hi {{1}}! 👋

Maine aapke email par 3 projects ka detailed comparison bheji hai.
Subject: {{2}}

Agar inbox mein na dikhe to spam/promotions check karein. Reply karein agar call ya site visit chahiye.
```

### COPY → Meta sample values

**{{1}}**
```
Harshit
```

**{{2}}**
```
Singapore Marina vs One Street — comparison for you
```

---

## 7. `ssp_followup_breakup`

| Field | Value |
|-------|-------|
| **Category** | Marketing |
| **Variables** | `{{1}}` = first name · `{{2}}` = soft goodbye · `{{3}}` = project |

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

## 8. `ssp_visit_reminder_24h`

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

## 9. `ssp_visit_reminder_2h`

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

## 10. `ssp_visit_no_show`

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

## 11. `ssp_visit_post`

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

## Quick notes

- **CTWA / inbound WhatsApp:** welcome bubbles are free session text (same copy as above); templates not required while 24h window is open.
- **Meta instant lead form:** both `ssp_lead_intro` and `ssp_lead_welcome` must be approved before leads get WhatsApp.
- **Emojis:** kept where Vaani uses them. Remove from template body if Meta rejects and resubmit.
