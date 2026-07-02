# Vaani Workflow Handoff

Date: 2026-07-02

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

- Not patched yet.
- Not deployed.
- Only mapped and inspected after Follow-Up deployment.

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

Recommended next steps:

- Fetch latest live n8n workflow first.
- Patch Workflow 3 locally only.
- Build a real-phone dry-run test around `6265447844` or another known test phone for inbound replies.
- Test cases: normal customer reply, duplicate inbound message, DND re-engagement, human mode, cold locked lead, site visit booking request, location request, price request, soft acknowledgment, missing phone, and missing token.
- Only deploy after live-derived JSON tests pass.

For the next deployment cycle, fetch the latest n8n workflow first, patch only the selected workflow path, run its tests, then update n8n through the workflow API.
