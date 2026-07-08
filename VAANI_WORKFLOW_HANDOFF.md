# Vaani Workflow Handoff

Date: 2026-07-03

## What was patched locally

Active n8n workflow: `Vaani — WhatsApp automation (multi-client)`

Local workflow file:

- `assets/Vaani.json`

## Workflow 1: Lead Capture

Fixed locally and deployed earlier to live n8n:

- Phone dedupe now normalizes variants like `6265447844`, `916265447844`, `+916265447844`.
- Removed exact `phone=eq...` duplicate lookup failure pattern.
- Added duplicate `+91` cleanup for bad numbers like `+91919109161927`.
- Fixed malformed phone-present IF condition.
- Hardened brochure and social welcome paths so missing upstream nodes/tokens skip cleanly instead of blocking.
- Patched unsafe config references in WhatsApp send nodes.

Scripts:

- `ivvlyn-dashboard/scripts/patch_lead_capture_hardening.py`
- `ivvlyn-dashboard/scripts/test-lead-capture-hardening.mjs`
- `ivvlyn-dashboard/scripts/test-vaani-phone-dedup.mjs`

## Workflow 2: Follow-Up Engine

Patched locally and deployed live on 2026-07-02:

- WhatsApp send nodes now use `Merge Client Into Lead` for phone ID/token instead of wrong Lead Capture nodes.
- Removed cross-flow references to `Clean Client Config` and `Fetch Client Config 1` from Follow-Up send/notify nodes.
- Follow-up sends normalize duplicate country-code phone formats.
- Salesperson notifications use merged salesperson phone and provider-matched body.
- Added site-visit guard: leads in `site_visit_booked` or `site_visit_completed` do not receive normal follow-ups and are not newly cold-locked by this engine.

Scripts:

- `ivvlyn-dashboard/scripts/patch_followup_engine_hardening.py`
- `ivvlyn-dashboard/scripts/test-followup-engine-hardening.mjs`
- `ivvlyn-dashboard/scripts/test-followup-real-lead-6265447844.mjs`

## Tests run

```bash
VAANI_WORKFLOW_JSON=assets/Vaani.json node ivvlyn-dashboard/scripts/test-followup-engine-hardening.mjs
node ivvlyn-dashboard/scripts/test-followup-engine-hardening.mjs
node ivvlyn-dashboard/scripts/test-followup-real-lead-6265447844.mjs
python3 ivvlyn-dashboard/scripts/test-followup-scenarios.py
node ivvlyn-dashboard/scripts/test-vaani-phone-dedup.mjs
node ivvlyn-dashboard/scripts/test-lead-capture-hardening.mjs
```

Real-phone local dry run:

- Phone used: `6265447844`
- Normalized send target: `916265447844`
- Steps 1-5 generated sendable WhatsApp payloads locally.
- Step 6 cold-locks only after cycle completion threshold.
- Paused, DND, human, booked visit, and completed visit leads do not auto-send.

Read-only Supabase lookup:

- Exact and contains lookup for `6265447844` / `916265447844` returned no lead rows.
- So the real-phone test used this phone as a local fixture, not an existing live DB row.

## Deployment status

- Lead Capture hardening was deployed live earlier.
- Follow-Up Engine hardening was deployed live after tests passed.

Latest live verification snapshot:

- `/tmp/vaani-live-after-followup-hardening.json`
- Live workflow stayed active with 380 nodes.
- Live verification found no bad Follow-Up references to `Clean Client Config` / `Fetch Client Config 1`.
- Live Follow-Up send/notify nodes contain `[ivvlyn] followup engine hardening v1`.

## Next Workflow To Patch Later

Workflow 3: `Incoming Reply` / Smart Router

Status:

- Patched and deployed live on 2026-07-03.
- Live workflow remained active with 380 nodes.
- Latest post-deploy live snapshot:
  - `/tmp/wf-live-after-incoming-reply-hardening.json`

Starting node:

- `Incoming Reply`

Reachable nodes:

- 78 nodes from `Incoming Reply`.

Initial risk findings:

- Several nodes still reference `Clean Client Config`; some are probably safe because `Fetch Client Config 1` is reachable, but this needs node-by-node confirmation.
- `Stage Calculator` references `Brochure Gate` and `Send Brochure via WhatsApp`, which are outside the Incoming Reply path. It uses `try/catch`, but behavior should be tested.
- `Outbound Cooldown Guard` references `Dedup Inbound Message`, `Normalize Lead Data`, `Persist Lead - Supabase`, and `Prep Existing Payload`; some are outside this path and need safety review.
- `Create Site Visit Record` references `Budget Matcher` and `Enrich Lead Brochure URL`; these are outside this path and may affect site-visit scheduling.
- `Log Outbound Message` references Lead Capture nodes like `Normalize Lead Data`, `Persist Lead - Supabase`, and `Prepare WA Request`; it has fallback logic but should be hardened for this path.
- `Send Enhanced WA Reply` should be tested for phone normalization and safe auth/provider selection.

Patch applied:

- `Check AI Mode` now supports both object-shaped and array-shaped lead rows.
  - Live bug found: upstream `Check Vaani Managed WF3` returns a plain object, but `Check AI Mode` was reading `$json[0].mode`.
  - Impact: AI-managed leads could route to salesperson-forward branch instead of Vaani auto-reply.
- `Log Inbound Message` now safely normalizes Supabase array/object responses when picking the UUID `messages.lead_id`.
- `Log Outbound Message` now safely normalizes Supabase array/object responses when picking the UUID `messages.lead_id`.
- Both log nodes are `continueRegularOutput` so inbox logging failure does not block the customer reply.
- No connection changes.
- No node count changes.

Scripts:

- `ivvlyn-dashboard/scripts/patch_incoming_reply_hardening.py`
- `ivvlyn-dashboard/scripts/test-incoming-reply-hardening.mjs`

Tests run after deployment against live post-deploy snapshot:

```bash
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-incoming-reply-hardening.json node ivvlyn-dashboard/scripts/test-incoming-reply-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-incoming-reply-hardening.json node ivvlyn-dashboard/scripts/test-followup-engine-hardening.mjs
python3 ivvlyn-dashboard/scripts/test-ctwa-reengagement.py
python3 ivvlyn-dashboard/scripts/test-visit-manager.py
node ivvlyn-dashboard/scripts/test-vaani-inbound-guards.mjs
node ivvlyn-dashboard/scripts/test-vaani-media-replies.mjs
```

Verified coverage:

- AI mode lead routes into Vaani reply path.
- Human mode lead still bypasses auto-reply.
- Inbound/outbound logs pick UUID from array Supabase responses.
- Duplicate/repeated reply guards pass.
- Brochure typo/request, multi-brochure, location/map, price/no-price, salesperson phone, and broker catalog reply tests pass.
- CTWA re-engagement, outbound cooldown, follow-up engine, and site visit manager regressions still pass.
- Full Vaani regression suite passed after updating stale test assertions from old Budget Matcher markers to live `v8 organic-greeting`:

```bash
node ivvlyn-dashboard/scripts/run-vaani-all-tests.mjs
```

Recommended next steps:

- Continue one workflow at a time from the latest live snapshot.
- Workflow 4 `Site Visit Manager` scheduled reminders was patched and deployed live on 2026-07-03.
- Existing timing/enrichment/mark-node logic was already live (`visit manager v4-schedule-resolve`) and applying `patch_visit_manager.py` made zero changes.
- Live bug found: visit reminder send nodes were reachable from `Route By Visit Action`, but URL/auth/body still referenced cross-workflow `Clean Client Config` / `Fetch Client Config 1`.
- Patched nodes only:
  - `Send WhatsApp - 24hr Reminder`
  - `Send WhatsApp - 2hr Reminder`
  - `Send WhatsApp - No Show`
  - `Send WhatsApp - Post Visit`
- No connection changes.
- No node count changes; live workflow remained active with 380 nodes.
- Latest post-deploy live snapshot:
  - `/tmp/wf-live-after-visit-send-hardening.json`

Scripts:

- `ivvlyn-dashboard/scripts/patch_visit_manager_send_nodes.py`
- `ivvlyn-dashboard/scripts/test-visit-manager-send-nodes.mjs`

Tests run after deployment against live post-deploy snapshot:

```bash
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-visit-send-hardening.json node ivvlyn-dashboard/scripts/test-visit-manager-send-nodes.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-visit-send-hardening.json node ivvlyn-dashboard/scripts/test-incoming-reply-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-visit-send-hardening.json node ivvlyn-dashboard/scripts/test-followup-engine-hardening.mjs
python3 ivvlyn-dashboard/scripts/test-visit-manager.py
python3 ivvlyn-dashboard/scripts/test-ctwa-reengagement.py
node ivvlyn-dashboard/scripts/test-vaani-inbound-guards.mjs
node ivvlyn-dashboard/scripts/test-vaani-media-replies.mjs
node ivvlyn-dashboard/scripts/run-vaani-all-tests.mjs
```

Verified coverage:

- Visit reminder/no-show/post-visit sends use `Route By Visit Action` for URL/auth/body.
- No stale `Clean Client Config` / `Fetch Client Config 1` references remain in those four send nodes.
- Visit sends normalize Indian phone numbers and preserve send → mark/log/update wiring.
- Incoming Reply history/context path remains intact: `Format Thread for Claude` fetches prior `messages`, `conversations`, and `activities` before `Claude - Enhanced Vaani Reply`.
- Full Vaani regression suite passed after deployment.

- Workflow 0 `Webhook - Interakt Inbound` / router plus Workflow 1 lead-capture persist path were patched and deployed live on 2026-07-03.
- Live bug found with a real CTWA lead payload for `6265447844`:
  - `Persist Lead - Supabase` failed with Supabase `23503` foreign-key error.
  - Root cause: `Normalize Lead Data` / `Prep Persist Lead Request` still defaulted to retired client UUID `1afe3351-fcc2-4aec-ba14-3b02666cddbb`, and the persist HTTP node ignored the prepared `persist_body`.
- Patched nodes only:
  - `Normalize Lead Data`
  - `Prep Persist Lead Request`
  - `Persist Lead - Supabase`
- Second live replay bug found:
  - Replaying the same Interakt `message.id` routed the existing lead to Workflow 3 and sent an extra brochure reply.
  - Patched `Vaani Engagement Router` to suppress duplicate existing-lead Interakt provider ids before `Forward to Workflow 3`.
- No connection changes.
- No node count changes; live workflow remained active with 380 nodes.
- Latest post-deploy live snapshot:
  - `/tmp/wf-live-after-lead-capture-client-persist.json`
- Final live deployment timestamp after duplicate guard:
  - `2026-07-03T05:22:18.144Z`

Scripts:

- `ivvlyn-dashboard/scripts/patch_lead_capture_client_persist.py`
- `ivvlyn-dashboard/scripts/test-lead-capture-client-persist.mjs`
- `ivvlyn-dashboard/scripts/patch_interakt_router_duplicate_guard.py`
- `ivvlyn-dashboard/scripts/test-interakt-router-duplicate-guard.mjs`

Tests run:

```bash
node ivvlyn-dashboard/scripts/test-lead-capture-client-persist.mjs
node ivvlyn-dashboard/scripts/test-interakt-router-duplicate-guard.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-lead-capture-and-router-dup-guard.json node ivvlyn-dashboard/scripts/test-incoming-reply-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-lead-capture-and-router-dup-guard.json node ivvlyn-dashboard/scripts/test-followup-engine-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-lead-capture-and-router-dup-guard.json node ivvlyn-dashboard/scripts/test-visit-manager-send-nodes.mjs
python3 ivvlyn-dashboard/scripts/test-visit-manager.py
python3 ivvlyn-dashboard/scripts/test-ctwa-reengagement.py
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-lead-capture-and-router-dup-guard.json node ivvlyn-dashboard/scripts/test-vaani-media-replies.mjs
node ivvlyn-dashboard/scripts/run-vaani-all-tests.mjs
```

Real live lead-flow verification:

- Posted inbound Interakt CTWA payload to live `/webhook/interakt-inbound`.
- Message id: `live-lead-flow-1783055738917`.
- Supabase lead created:
  - UUID: `5209ab5a-743a-4d22-9c10-b6653487ef06`
  - `lead_id`: `L-406199`
  - phone: `916265447844`
  - client_id: `370d4053-be24-4368-8f8b-68d8d9da4b03`
  - project: `Singapore Miracle`
  - `vaani_managed`: `true`
- n8n execution `12579` completed successfully through `Log Zoho Sync Result`.
- Vaani sent expected onboarding:
  - Intro video
  - Miracle welcome/brochure message
- After duplicate-guard deploy, replaying the exact same Interakt message id produced no new outbound:
  - Supabase messages stayed `total=6`, `outbound=3`.
  - n8n execution `12584` routed to `Log Legacy Inbound (Silent)` / no-op, not `Forward to Workflow 3`.

- Workflow 4 `Webhook - Visit Action` manual no-show/reschedule/complete path was patched and deployed live on 2026-07-03.
- Live workflow remained active with 380 nodes.
- Latest post-deploy live snapshot:
  - `/tmp/wf-live-after-visit-action-hardening.json`
- Live bugs/risk found:
  - `Process Visit Action` contained n8n-expression-escaped JS backrefs (`$$1`) inside a Code node. In a Code node, `$$1` produces literal `$1`, which explains leaked `$1` text even when the send node itself is fixed.
  - `Mark Visit No Show` changed the visit status first, then `Trigger No Show Message` looked only for `status=confirmed`, so no-show customer follow-up could be skipped.
  - Manual complete/reschedule command nodes only patched `site_visits`; lead stage was not updated consistently.
- Patched nodes only:
  - `Process Visit Action`
  - `Mark Visit Complete`
  - `Mark Visit No Show`
  - `Mark Visit Rescheduled`
  - `Trigger No Show Message`
- No connection changes.
- No node count changes.
- Reply parser guard also patched to strip leaked standalone/boundary `$1` / `$2` placeholders:
  - `ivvlyn-dashboard/scripts/parse-enhanced-reply-minimal.js`
  - `ivvlyn-dashboard/scripts/parse-enhanced-reply-vaani.js`

Scripts:

- `ivvlyn-dashboard/scripts/patch_visit_action_hardening.py`
- `ivvlyn-dashboard/scripts/test-visit-action-hardening.mjs`

Tests run after deployment against live post-deploy snapshot:

```bash
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-visit-action-hardening.json node ivvlyn-dashboard/scripts/test-visit-action-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-visit-action-hardening.json node ivvlyn-dashboard/scripts/test-visit-manager-send-nodes.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-visit-action-hardening.json node ivvlyn-dashboard/scripts/test-incoming-reply-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-visit-action-hardening.json node ivvlyn-dashboard/scripts/test-followup-engine-hardening.mjs
python3 ivvlyn-dashboard/scripts/test-visit-manager.py
python3 ivvlyn-dashboard/scripts/test-ctwa-reengagement.py
node ivvlyn-dashboard/scripts/test-vaani-media-replies.mjs
node ivvlyn-dashboard/scripts/test-vaani-inbound-guards.mjs
node ivvlyn-dashboard/scripts/run-vaani-all-tests.mjs
```

Verified coverage:

- `Process Visit Action` has clean JS backrefs (`$1`, not `$$1`) and placeholder sanitization.
- Manual complete/no-show/reschedule nodes preserve existing wiring.
- Manual complete updates `site_visits.status=completed` and lead stage `site_visit_completed`.
- Manual no-show resolves the active visit, then triggers `/webhook/visit-action`.
- Manual reschedule no longer corrupts the schedule by setting a fake rescheduled state without a new time; it marks `reschedule_requested` and keeps lead in booked visit handling.
- Scheduled visit sends, Incoming Reply, Follow-Up Engine, CTWA re-engagement, and full Vaani regression suite still pass.

Real live no-send verification:

- Used existing test lead:
  - UUID: `5209ab5a-743a-4d22-9c10-b6653487ef06`
  - `lead_id`: `L-406199`
  - phone: `916265447844`
  - name: `Harshit Test Lead`
- Created a temporary `site_visits` row, posted to live `/webhook/visit-action` with `action=no_show` and `send_message=false`.
- n8n execution `12791` completed successfully through `Process Visit Action`.
- Temporary visit changed to `status=no_show`.
- Test lead changed to `stage=site_visit_no_show` and `follow_up_step=1`.
- Outbound message count stayed unchanged (`before=4`, `after=4`), so no WhatsApp/customer message was sent.
- Cleanup completed:
  - temporary visit deleted
  - test lead restored to original stage/status/follow-up fields

- Workflow 5 `Meta Webhook` was patched and deployed live on 2026-07-03.
- Live workflow remained active with 380 nodes.
- Latest post-deploy live snapshot:
  - `/tmp/wf-live-after-meta-webhook-hardening.json`
- Live risk found:
  - `Process Meta Leadgen` intentionally uses `continueRegularOutput`, so a Graph/API failure can produce an error-shaped item instead of stopping the path.
  - `Forward Meta Lead Capture` previously forwarded whatever `$json` it received to `/webhook/lead-capture`, which meant an error-shaped/non-lead payload could leak into lead capture.
- Patched node only:
  - `Forward Meta Lead Capture`
- No connection changes.
- No node count changes.
- Guard now requires:
  - `event === "lead_capture"`
  - non-empty `client_id`
  - normalized phone length of at least 12 digits
  - `source === "meta_lead_form"`
  - normalized `phone` and `phone_number` before forwarding.

Scripts:

- `ivvlyn-dashboard/scripts/patch_meta_webhook_hardening.py`
- `ivvlyn-dashboard/scripts/test-meta-webhook-hardening.mjs`
- `ivvlyn-dashboard/scripts/test-meta-webhook-live.py`

Tests run after deployment against live post-deploy snapshot:

```bash
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-meta-webhook-hardening.json node ivvlyn-dashboard/scripts/test-meta-webhook-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-meta-webhook-hardening.json node ivvlyn-dashboard/scripts/test-visit-action-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-meta-webhook-hardening.json node ivvlyn-dashboard/scripts/test-incoming-reply-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-meta-webhook-hardening.json node ivvlyn-dashboard/scripts/test-followup-engine-hardening.mjs
python3 ivvlyn-dashboard/scripts/test-meta-lead-ingest.py
python3 ivvlyn-dashboard/scripts/test-meta-lead-perfect.py
python3 ivvlyn-dashboard/scripts/test-ssp-project-assets-meta.py
node ivvlyn-dashboard/scripts/run-vaani-all-tests.mjs
python3 ivvlyn-dashboard/scripts/test-meta-webhook-live.py
```

Verified coverage:

- `Meta Webhook` still reaches verification, POST parsing, leadgen processing, DM identification, and the existing lead/router path.
- Reachable Code nodes from `Meta Webhook` are scanned for escaped `$$1` / `$$2` replacement backrefs; none found.
- `Forward Meta Lead Capture` rejects non-lead, missing-client, missing-phone, and wrong-source payloads before forwarding.
- Valid Meta lead form payload is normalized to `phone=916265447844` / `phone_number=916265447844`.
- Meta verification parser and POST parser execute locally for leadgen and non-leadgen examples.
- Existing Visit Action, Incoming Reply, Follow-Up Engine, Meta ingest/perfect mapping, SSP project asset mapping, and full Vaani regression suite still pass.

Safe live verification:

- Invalid verification GET returned HTTP 200 with normal non-lead acknowledgement, but did not return the challenge, so a wrong token was not accepted.
- Non-leadgen Meta feed payload returned HTTP 200 and execution `12798` stopped before `Forward Meta Lead Capture`.
- Invalid leadgen payload returned HTTP 200 and execution `12799` produced:
  - `Process Meta Leadgen` error-shaped item: `Request failed with status code 400`
  - `Forward Meta Lead Capture` guard failure at JSON Body evaluation before any valid lead-capture request body existed.

- Workflow 6 `Takeover Webhook` was patched and deployed live on 2026-07-03.
- Live workflow remained active with 380 nodes.
- Latest post-deploy live snapshot:
  - `/tmp/wf-live-after-takeover-webhook-hardening.json`
- Live bugs/risk found:
  - Confirmation nodes referenced `Clean Client Config` / `Fetch Client Config 1`, but those nodes are not reachable from `Takeover Webhook`.
  - Confirmation URL could select Interakt while the JSON body stayed Meta-shaped.
  - `Set Human Mode` / `Set AI Mode` use `continueRegularOutput`; if Supabase returned an error-shaped item, confirmation could still attempt to send.
- Patched nodes only:
  - `Parse Command`
  - `Set Human Mode`
  - `Set AI Mode`
  - `Confirm Takeover`
  - `Confirm Handback`
- No connection changes.
- No node count changes.
- Guard now requires a returned lead row with the expected mode before sending confirmation.
- Confirmation sends now use Interakt-shaped body only, with normalized local 10-digit salesperson phone.
- Missing/invalid salesperson phone blocks confirmation before a valid WhatsApp request body exists.

Scripts:

- `ivvlyn-dashboard/scripts/patch_takeover_webhook_hardening.py`
- `ivvlyn-dashboard/scripts/test-takeover-webhook-hardening.mjs`
- `ivvlyn-dashboard/scripts/test-takeover-webhook-live.py`

Tests run after deployment against live post-deploy snapshot:

```bash
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-takeover-webhook-hardening.json node ivvlyn-dashboard/scripts/test-takeover-webhook-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-takeover-webhook-hardening.json node ivvlyn-dashboard/scripts/test-meta-webhook-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-takeover-webhook-hardening.json node ivvlyn-dashboard/scripts/test-incoming-reply-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-takeover-webhook-hardening.json node ivvlyn-dashboard/scripts/test-followup-engine-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-takeover-webhook-hardening.json node ivvlyn-dashboard/scripts/test-visit-action-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-takeover-webhook-hardening.json node ivvlyn-dashboard/scripts/test-visit-manager-send-nodes.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-takeover-webhook-hardening.json node ivvlyn-dashboard/scripts/test-vaani-media-replies.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-takeover-webhook-hardening.json node ivvlyn-dashboard/scripts/test-vaani-inbound-guards.mjs
python3 ivvlyn-dashboard/scripts/test-visit-manager.py
python3 ivvlyn-dashboard/scripts/test-ctwa-reengagement.py
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-takeover-webhook-hardening.json node ivvlyn-dashboard/scripts/run-vaani-all-tests.mjs
python3 ivvlyn-dashboard/scripts/test-takeover-webhook-live.py
```

Safe real-lead live verification:

- Used existing test lead:
  - UUID: `5209ab5a-743a-4d22-9c10-b6653487ef06`
  - `lead_id`: `L-406199`
- Posted `TAKE L-406199` to live `/webhook/takeover-handler` with invalid salesperson phone `12345`.
- n8n execution `12802` completed; lead temporarily changed to `mode=human`, `assigned_to=12345`; `Confirm Takeover` stopped at JSON Body guard, so no valid WhatsApp confirmation body was built.
- Posted `AI L-406199` with invalid salesperson phone.
- n8n execution `12803` completed; lead temporarily changed back to `mode=ai`; `Confirm Handback` stopped at JSON Body guard.
- Cleanup restored the test lead to original `mode=ai`, `assigned_to=unassigned`, and original takeover/handback timestamps.

- Workflow 7 `Human Mode Timeout Check` was patched and deployed live on 2026-07-03.
- Live workflow remained active with 380 nodes.
- Latest post-deploy live snapshot:
  - `/tmp/wf-live-after-human-timeout-hardening.json`
- Live bugs/risk found:
  - `Notify Salesperson - Human Timeout` referenced unreachable `Clean Client Config` / `Fetch Client Config 1`.
  - Notification URL could select Interakt while the body was Meta-shaped.
  - Notification had hardcoded fallback phone `916265447844`, which could send timeout alerts to the wrong real number.
  - Timeout age used `last_reply_at || updated_at || created_at`, not `takeover_at`, so it did not measure actual human-mode duration.
  - The schedule had no alert timestamp/update column; repeated 6-hour alerts were possible for old human-mode leads.
- Patched nodes only:
  - `Fetch Human Mode Leads`
  - `Human Timeout Calculator`
  - `Notify Salesperson - Human Timeout`
- No connection changes.
- No node count changes.
- Guard now:
  - fetches only human, unpaused leads with `takeover_at` present
  - uses `takeover_at` age, not last reply/update time
  - alerts only in the 48-54 hour window to avoid repeated every-6-hour spam without adding a schema dependency
  - skips paused, DND, cold-locked, closed, lost, and invalid-salesperson-phone leads
  - uses Interakt-shaped notification body only
  - has no hardcoded fallback salesperson phone
- Correction during live verification:
  - Initial patch selected `salesperson_phone`, but production `leads` does not have that column.
  - Live DB-shape check caught this before relying on the schedule.
  - Corrected v2 deploy removed `salesperson_phone` from the Supabase select; live fetch then passed.

Scripts:

- `ivvlyn-dashboard/scripts/patch_human_timeout_hardening.py`
- `ivvlyn-dashboard/scripts/test-human-timeout-hardening.mjs`
- `ivvlyn-dashboard/scripts/test-human-timeout-live.py`

Tests run after corrected deployment against live post-deploy snapshot:

```bash
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-human-timeout-hardening.json node ivvlyn-dashboard/scripts/test-human-timeout-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-human-timeout-hardening.json node ivvlyn-dashboard/scripts/test-takeover-webhook-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-human-timeout-hardening.json node ivvlyn-dashboard/scripts/test-incoming-reply-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-human-timeout-hardening.json node ivvlyn-dashboard/scripts/run-vaani-all-tests.mjs
python3 ivvlyn-dashboard/scripts/test-human-timeout-live.py
```

Safe live DB-shape verification:

- Inserted temporary lead `HT-50D89EEF55` with:
  - `mode=human`
  - `takeover_at` about 49 hours old
  - invalid `assigned_to=12345`
- Live Supabase fetch returned the temp lead using the corrected production select.
- Patched calculator skipped it because the salesperson phone was invalid, so no valid notification target existed.
- Temp lead was deleted.

- Workflow 8 `Zoho Lead Poll Trigger` was patched and deployed live on 2026-07-03.
- Live workflow remained active with 380 nodes.
- Latest post-deploy live snapshot:
  - `/tmp/wf-live-after-zoho-poll-hardening.json`
- Live bugs/risk found:
  - Missing Zoho credentials still flowed into token refresh / read / fetch instead of stopping cleanly.
  - Zoho/API error-shaped responses could continue into lead processing.
  - Zoho lead creation could default to invalid client IDs or malformed phone values.
  - Supabase insert errors could still flow into `Prep Vaani Trigger` / lead-capture trigger.
  - Lead-capture trigger URL was hardcoded instead of using the configured n8n base.
- Patched nodes only:
  - `Prep Zoho Token Refresh`
  - `Prep Zoho Read`
  - `Zoho - Refresh Access Token`
  - `Process Zoho Leads`
  - `Zoho Dedup Logic`
  - `Create Lead from Zoho`
  - `Prep Vaani Trigger`
  - `Trigger Vaani First Message`
  - `Prep Lead Counter Increment`
  - `Increment Lead Credits Used`
- No connection changes.
- No node count changes.
- Guard now:
  - stops poll path when Zoho credentials/token are missing
  - stops on Zoho error-shaped output
  - skips Zoho leads without valid Indian mobile numbers
  - normalizes Zoho phones to `91XXXXXXXXXX`
  - requires a valid UUID `client_id` before Supabase insert
  - blocks lead-capture trigger when Supabase insert failed or returned no `lead_id`
  - uses configured `N8N_WEBHOOK_BASE` / `N8N_BASE_URL` for the internal lead-capture trigger.

Scripts:

- `ivvlyn-dashboard/scripts/patch_zoho_poll_hardening.py`
- `ivvlyn-dashboard/scripts/test-zoho-poll-hardening.mjs`
- `ivvlyn-dashboard/scripts/test-zoho-poll-live.py`

Tests run after deployment against live post-deploy snapshot:

```bash
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-zoho-poll-hardening.json node ivvlyn-dashboard/scripts/test-zoho-poll-hardening.mjs
python3 ivvlyn-dashboard/scripts/test-zoho-crm-direct.py
python3 ivvlyn-dashboard/scripts/test-zoho-unified-forward.py
python3 ivvlyn-dashboard/scripts/test-zoho-ctwa-enrich.py
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-zoho-poll-hardening.json node ivvlyn-dashboard/scripts/test-human-timeout-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-zoho-poll-hardening.json node ivvlyn-dashboard/scripts/test-takeover-webhook-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-zoho-poll-hardening.json node ivvlyn-dashboard/scripts/test-incoming-reply-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-zoho-poll-hardening.json node ivvlyn-dashboard/scripts/test-followup-engine-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-zoho-poll-hardening.json node ivvlyn-dashboard/scripts/test-meta-webhook-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-zoho-poll-hardening.json node ivvlyn-dashboard/scripts/test-visit-action-hardening.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-zoho-poll-hardening.json node ivvlyn-dashboard/scripts/test-visit-manager-send-nodes.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-zoho-poll-hardening.json node ivvlyn-dashboard/scripts/test-vaani-media-replies.mjs
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-zoho-poll-hardening.json node ivvlyn-dashboard/scripts/test-vaani-inbound-guards.mjs
python3 ivvlyn-dashboard/scripts/test-visit-manager.py
python3 ivvlyn-dashboard/scripts/test-ctwa-reengagement.py
VAANI_WORKFLOW_JSON=/tmp/wf-live-after-zoho-poll-hardening.json node ivvlyn-dashboard/scripts/run-vaani-all-tests.mjs
python3 ivvlyn-dashboard/scripts/test-zoho-poll-live.py
```

Safe live DB-shape verification:

- Inserted temporary Supabase lead `ZL-CODEX-18684346` with the exact shape produced by the patched Zoho poll path:
  - UUID: `328b5611-64fe-4834-8c03-aa55bbf5e906`
  - phone: `919990086028`
  - source: `zoho`
  - valid SSP `client_id`
- Production schema accepted the payload.
- Outbound message count for that temp lead stayed `0`.
- Temp lead was deleted.

- Test-maintenance note:
  - `test-zoho-ctwa-enrich.py` had stale marker assertions for the old enriched-body Interakt→Zoho forward mode.
  - Updated it to also accept the current signed/raw `zoho webhook-only v7` contract while still checking project/signature behavior.

- Shared Zoho CRM field-mapping hotfix was patched and deployed live on 2026-07-03.
- This was a shared helper/node update, not the full audit of `Zoho Webhook - New Lead Push` yet.
- Latest post-deploy live snapshot:
  - `/tmp/wf-live-after-zoho-crm-field-mapping.json`
- Patched shared direct-CRM helper and all Zoho prep/upsert nodes refreshed from it:
  - `ivvlyn-dashboard/scripts/zoho_crm_direct.js`
  - `Prep Zoho New Lead`
  - `Prep Zoho Payload`
  - `Prep Zoho Interakt CRM`
  - `Prep Zoho Backfill`
  - `Prep Zoho Site Visit`
  - `Zoho CRM - Upsert Lead`
- Exact Zoho project labels now sent:
  - `Riyasat Mahal`
  - `Oracle city`
  - `Virasat A`
  - `One Street`
  - `Maharaja`
  - `Luxuria B`
- Zoho phone now normalizes to `+91XXXXXXXXXX`.
- Zoho `Project_Name` is sent as a JSON array because live Zoho rejected a string and accepted the array shape.
- Added Zoho next-action fields:
  - `Next_Course_of_Action`
  - `Next_Course_of_Action_Remarks`
  - `Expected_Date_For_Next_Course_of_Action`
- Expected action date format is `MMDD,YYYY 11:00AM` in Asia/Kolkata.
- Action mapping includes:
  - site visit/booked visit -> `Planning Site Visit`
  - no answer/not picked -> `Call Not Pick`
  - callback/follow-up -> `Call Back`
  - manager/client meeting/completed visit -> `Final Meeting with manager & Client`
  - booking/token/plot booking -> `Pllaning to Book Plot`
  - future/later/cold -> `Future Planning`
- Live Zoho field validation:
  - Temporary upsert with `Project_Name: "Virasat A"` failed because Zoho expected `jsonarray`.
  - Temporary upsert with `Project_Name: ["Virasat A"]`, `Phone: "+91..."`, next action, remarks, and expected date succeeded.
  - Temporary Zoho lead id `835119000017389079` was deleted immediately after validation.
- New test:
  - `ivvlyn-dashboard/scripts/test-zoho-crm-field-mapping.mjs`
- Post-deploy tests passed:
  - `node ivvlyn-dashboard/scripts/test-zoho-crm-field-mapping.mjs`
  - `python3 ivvlyn-dashboard/scripts/test-zoho-crm-direct.py`
  - `python3 ivvlyn-dashboard/scripts/test-zoho-unified-forward.py`
  - `python3 ivvlyn-dashboard/scripts/test-zoho-ctwa-enrich.py`
  - `VAANI_WORKFLOW_JSON=/tmp/wf-live-after-zoho-crm-field-mapping.json node ivvlyn-dashboard/scripts/run-vaani-all-tests.mjs`

- Next candidate: `Zoho Webhook - New Lead Push`.
- For each next workflow: fetch latest live n8n workflow first, patch only that selected path, run live-derived JSON tests, then deploy through the n8n workflow API.

## Hotfix 2026-07-04: leaked `$1`/`$2` in live Vaani replies

Client-reported live bug: Vaani WhatsApp replies contained literal `$1` / `$2` text and
duplicated numbering (`1) 1) Singapore Marina`, `2) 2) Singapore Marina`).

Root cause found:

- A `stripLeakedReplacementPlaceholders` guard against this exact class of bug (leaked JS
  `.replace()` backreferences) had already been written locally in
  `ivvlyn-dashboard/scripts/parse-enhanced-reply-minimal.js` /
  `parse-enhanced-reply-vaani.js` in an earlier session, but was **never deployed** to the
  live `Parse Enhanced Reply` n8n node — confirmed by diffing the live node's `jsCode`
  against the local file (live code was missing the guard entirely and had a weaker
  `numberProjectOptions` dedupe check).
- Even the undeployed local guard had a remaining gap: it only stripped `$1`/`$2` when
  preceded by whitespace/punctuation/line-start. When the placeholder was glued directly
  onto a word with no boundary (e.g. `rahega$1`, `milenge$1` — exactly what the client
  reported), it was not matched and leaked through.

Fix:

- `stripLeakedReplacementPlaceholders` (in both parser scripts) and `cleanRenderedMessageText`
  (dashboard display formatter, `ivvlyn-dashboard/src/lib/messaging/format-message-body.ts`)
  now unconditionally strip any `\$\d+` sequence. SSP/Vaani text never legitimately contains
  `$` followed by digits (prices are ₹/Rs/lakh/crore only), so this is safe.
- Duplicate numbering (`1) 1)`, `2) 2)`) collapse regex simplified/kept.
- Added regression test in `ivvlyn-dashboard/scripts/test-vaani-media-replies.mjs`:
  "strips leaked placeholders glued directly onto words (live client-reported bug)".

Deployed:

- Live `Parse Enhanced Reply` node's `jsCode` updated to the fixed
  `parse-enhanced-reply-minimal.js` via n8n workflow API (single-node update only, no
  connection/node-count changes — live workflow remained active with 380 nodes).
- Verified post-deploy: live node's `jsCode` byte-matches local file; extracted
  `stripLeakedReplacementPlaceholders` from the live node and re-ran the exact leaked
  client message through it — no `$1`/`$2` and no duplicate numbering remain.
- Re-ran `test-incoming-reply-hardening.mjs` and `test-followup-engine-hardening.mjs`
  against the live post-deploy snapshot; both still pass.

Not yet deployed (dashboard):

- `ivvlyn-dashboard/src/lib/messaging/format-message-body.ts` (used by
  `src/lib/conversations/load-thread.ts` and `n8n-messages.ts` for inbox rendering) has the
  matching fix applied locally but is uncommitted — needs a normal commit + deploy of the
  Next.js dashboard (Vercel) for the inbox UI to reflect it.

For the next deployment cycle, fetch the latest n8n workflow first, patch only the selected workflow path, run its tests, then update n8n through the workflow API.

## Hotfix 2026-07-04 (later same day): `$1`/`$2` still leaking after the first hotfix above

Client re-reported the exact same class of bug minutes after the first hotfix was verified deployed
("hii" from 6265447844 → reply had `free ho$1` / `$2 The Grand Virasat` / `milenge$1` / `$2 +91 ...`).

Root cause: the earlier hotfix only patched the `Parse Enhanced Reply` node. But the live workflow has
a **second, independent copy** of the WhatsApp-formatting logic (`structureWhatsAppProse`,
`fixVaaniHindiFeminine`, `fixBadNameGreeting`, etc.) inlined into the `Send Enhanced WA Reply` HTTP
node's `jsonBody` expression, which runs *after* `Parse Enhanced Reply` and re-processes the
already-clean `reply_text`. That copy is generated from `ivvlyn-dashboard/scripts/vaani_voice_js.py`
(`VAANI_VOICE_HELPERS_JS`) via `patch_interakt_integration.py`'s `_interakt_helpers_js()`, which ran
every JS replacement string through `re.sub(r'\$(\d)', r'$$\1', ...)` — turning legitimate regex
backreferences like `'$1\n\n$2'` into the literal text `$1` / `$2` on output. Confirmed by pulling the
live `Send Enhanced WA Reply` node's `jsonBody` via the n8n API and finding `'$$1\n\n$$2'`-style
replacement strings.

Fix:

- `vaani_voice_js.py`: rewrote every affected `.replace(regex, 'string with $N')` call to use a
  function replacer (`.replace(regex, function(_, a, b){ return a + '\n\n' + b; })`) instead of a
  string with backreferences. This makes the `$(\d) -> $$\1` escaping step in the deploy scripts a
  no-op (there are no more bare `$N` sequences to corrupt), so it's safe regardless of whether that
  escaping step exists.
- `patch_interakt_integration.py` (`INTERAKT_REPLY_BODY`): added `msg = msg.replace(/\$\d+/g, '');`
  right after `structureWhatsAppProse(msg)` as a final defense-in-depth strip, matching the same
  guard already present in `Parse Enhanced Reply`.
- Deployed: regenerated only the `jsonBody` field of the live `Send Enhanced WA Reply` node (via the
  n8n workflow API, single-field change — fetched the live workflow immediately before the PUT so
  `nodes`/`connections` for every other node round-tripped unchanged; verified node count stayed 380
  and the workflow stayed active). Verified post-deploy: live node's `jsonBody` byte-matches the
  freshly generated `INTERAKT_REPLY_BODY`.
- Verified the fix against the exact client-reported text: ran it through the corrected
  `structureWhatsAppProse` and confirmed no `$\d` sequences remain in the output.
- `scripts/test-whatsapp-structure.mjs` already had a regression test (lines ~33-54) that runs
  `vaani_voice_js.py`'s helpers through the same `$(\d) -> $$\1` escaping and asserts no leaked
  placeholders — it now passes because the source no longer contains bare `$N` backreferences.

Lesson for future patches: any inline JS embedded in an n8n `={{ }}` HTTP node expression that
duplicates logic from a script file must be re-deployed to *every* node that embeds a copy, not just
the first one found — grep the live workflow's node `jsonCode`/`jsonBody` fields for the function name
being patched, not just the most obviously-named node.

## Current Fixed vs Remaining Count

Live n8n shape:

- One large active n8n workflow: `Vaani — WhatsApp automation (multi-client)`.
- Node count: 380.
- This one canvas contains many logical flows, so "workflow" here means a trigger/path inside the large n8n workflow.

Fixed and live-tested so far: 10 production flows.

1. Lead Capture / Supabase persist path
2. Interakt Inbound Router
3. Incoming Reply / Vaani AI reply path
4. Follow-Up Engine
5. Site Visit Manager scheduled reminder/no-show/post-visit sends
6. `Webhook - Visit Action` manual visit action path: reschedule / no-show / complete
7. `Meta Webhook` verification / Meta leadgen / non-leadgen routing path
8. `Takeover Webhook` salesperson TAKE / AI handoff path
9. `Human Mode Timeout Check` scheduled human-takeover timeout alert path
10. `Zoho Lead Poll Trigger` scheduled Zoho inbound poll path

Remaining production flows to audit/fix: 5.

1. `Zoho Webhook - New Lead Push`
2. `Webhook - Zoho Backfill`
3. `Webhook - Zoho Lead Backfill`
4. `Webhook - Run Followup Engine`
5. `Webhook - Run Visit Engine`

Separate demo/test-only flow: 1.

1. `Webhook - Demo Followup Stages`

Recommended next flow:

- `Zoho Webhook - New Lead Push`.
