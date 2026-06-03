# SSP / Vaani — WhatsApp Message Templates (Meta Business Manager)

Submit these in **Meta Business Manager → WhatsApp Manager → Message templates**.  
Language: **English (`en`)**. Names must match **exactly** (lowercase, underscores).

Set in n8n environment (defaults shown):

| Env variable | Default template name |
|--------------|----------------------|
| `SSP_WA_TPL_LEAD_WELCOME` | `ssp_lead_welcome` |
| `SSP_WA_TPL_FOLLOWUP_1` | `ssp_followup_properties` |
| `SSP_WA_TPL_FOLLOWUP_2` | `ssp_followup_urgent` |
| `SSP_WA_TPL_FOLLOWUP_3` | `ssp_followup_social` |
| `SSP_WA_TPL_FOLLOWUP_4` | `ssp_followup_email_nudge` |
| `SSP_WA_TPL_FOLLOWUP_5` | `ssp_followup_breakup` |
| `SSP_WA_TPL_VISIT_24H` | `ssp_visit_reminder_24h` |
| `SSP_WA_TPL_VISIT_2H` | `ssp_visit_reminder_2h` |
| `SSP_WA_TPL_VISIT_NO_SHOW` | `ssp_visit_no_show` |
| `SSP_WA_TPL_VISIT_POST` | `ssp_visit_post` |
| `SSP_WA_TEMPLATE_LANG` | `en` |

---

## 1. `ssp_lead_welcome` — Marketing

**Use:** Meta Lead Form first WhatsApp (business-initiated).

**Body:**
```
Hi {{1}},

Thank you for enquiring about {{2}} with Sarthak Singapore Group.

I am Vaani, your property advisor. {{3}}

Reply on WhatsApp anytime for site visits or project details.

— Vaani, Sarthak Singapore Group
```

| Variable | Sample | Max ~chars |
|----------|--------|------------|
| {{1}} | Harshit | 40 |
| {{2}} | Singapore Marina | 60 |
| {{3}} | We have 3 and 4 BHK options with premium amenities near Bombay Hospital. | 240 |

---

## 2. `ssp_followup_properties` — Marketing

**Use:** Follow-up step 1 (4 hours).

**Body:**
```
Hi {{1}},

Hope you are doing well. {{2}}

Would you like to schedule a site visit this weekend? Reply YES and we will confirm a slot.

— Vaani, Sarthak Singapore Group
```

| {{1}} | First name | 40 |
| {{2}} | Property snippet (2 projects / urgency) | 280 |

---

## 3. `ssp_followup_urgent` — Marketing

**Use:** Follow-up step 2 (24 hours).

**Body:**
```
Hi {{1}},

Quick update on {{2}}: {{3}}

Reply to block a visit slot before units move.

— Vaani
```

| {{1}} | First name | 40 |
| {{2}} | Project / area | 60 |
| {{3}} | Urgency line | 200 |

---

## 4. `ssp_followup_social` — Marketing

**Use:** Follow-up step 3 (3 days).

**Body:**
```
Hi {{1}},

Wanted to share a quick success story: {{2}}

Happy to arrange a private showing if you are interested.

— Vaani
```

| {{1}} | First name | 40 |
| {{2}} | Social proof / testimonial snippet | 280 |

---

## 5. `ssp_followup_email_nudge` — Utility

**Use:** Follow-up step 4 (5 days) — WhatsApp nudge after email.

**Body:**
```
Hi {{1}},

I emailed you a comparison of 3 projects. Subject: {{2}}

Please check inbox and spam/promotions. Reply here for a call or site visit.

— Vaani
```

| {{1}} | First name | 40 |
| {{2}} | Email subject line | 120 |

---

## 6. `ssp_followup_breakup` — Marketing

**Use:** Follow-up step 5 (8 days).

**Body:**
```
Hi {{1}},

No pressure at all — I understand you may be busy. {{2}}

Whenever you are ready to explore {{3}}, we are here. Wishing you the best.

— Vaani
```

| {{1}} | First name | 40 |
| {{2}} | Soft goodbye line | 160 |
| {{3}} | Project / area | 60 |

---

## 7. `ssp_visit_reminder_24h` — Utility

**Use:** 24 hours before site visit.

**Body:**
```
Hi {{1}},

Reminder: your site visit for {{2}} is scheduled for {{3}}.

Reply YES to confirm or RESCHEDULE for another time.

— Vaani, Sarthak Singapore Group
```

| {{1}} | First name | 40 |
| {{2}} | Project name | 80 |
| {{3}} | Date and time (human readable) | 80 |

---

## 8. `ssp_visit_reminder_2h` — Utility

**Use:** ~2 hours before site visit.

**Body:**
```
Hi {{1}},

Your visit to {{2}} is in about 2 hours ({{3}}).

Location: {{4}}

See you soon. Reply if you need directions or want to reschedule.

— Vaani
```

| {{1}} | First name | 40 |
| {{2}} | Project | 80 |
| {{3}} | Time today | 40 |
| {{4}} | Address or maps link | 120 |

---

## 9. `ssp_visit_no_show` — Utility

**Use:** 1–3 hours after missed visit.

**Body:**
```
Hi {{1}},

We missed you at today's visit to {{2}}. No worries at all.

Reply RESCHEDULE and we will find a time that works for you.

— Vaani
```

| {{1}} | First name | 40 |
| {{2}} | Project | 80 |

---

## 10. `ssp_visit_post` — Utility

**Use:** ~24 hours after completed visit.

**Body:**
```
Hi {{1}},

Thank you for visiting {{2}}. {{3}}

Reply with any questions or if you would like to take the next step.

— Vaani
```

| {{1}} | First name | 40 |
| {{2}} | Project | 80 |
| {{3}} | Feedback / next-step line | 200 |

---

## Runtime behaviour (Vaani / n8n)

- **Inside 24h** of lead's last inbound message (`last_reply_at` / `last_customer_message_at`): send **session text** (Claude free-form).
- **Outside 24h**: send **template** above with Claude/lead-filled `{{n}}` values.
- **Meta Lead Form welcome**: always **template** (no prior WhatsApp from customer).
- **CTWA / inbound reply**: **session text** while window open.

**Interakt clients** (`INTERAKT_API_KEY` set): same rules — session uses `type: Text`; template mode uses `type: Template` with `bodyValues: [param1, param2, ...]`. Template names are the same as Meta (`SSP_WA_TPL_*` env vars). Optional: `INTERAKT_TEMPLATE_LANG=en`.

After Meta approves all templates, set env vars on n8n if you use non-default names.
