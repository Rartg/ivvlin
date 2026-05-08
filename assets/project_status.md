# Project Status - WhatsApp-like Instant Messaging

Last updated: 2026-05-08

## Goal

Deliver near-instant (WhatsApp-like) messaging from dashboard to contact with correct receipts, reliable routing, and automation/human handover safety.

## Progress Log

### 2026-05-08 - Phase 1 started

- Added optional synchronous send path in `ivvlyn-dashboard/src/app/api/messaging/outbound/enqueue/route.ts`.
- New behavior:
  - `dispatch_now` request field (`true` / `1`) can trigger immediate mini-drain.
  - `MESSAGING_ENQUEUE_DISPATCH_NOW=1` enables this by default.
  - `MESSAGING_ENQUEUE_SYNC_DRAIN_MAX` controls how many jobs are drained inline (default `3`, max `10`).
  - API response now includes `dispatched_now`.
- This reduces queue waiting time when cron is slow or when `after()` is delayed.

### 2026-05-08 - Receipt UX upgrade

- Updated `ivvlyn-dashboard/src/components/dashboard/ConversationThread.tsx` to show clearer outbound receipt states:
  - Pending/queued -> clock icon
  - Sent -> single tick
  - Delivered -> double tick
  - Read -> double tick (highlighted)
  - Failed -> alert icon + retry action
- Fixed realtime mapping so `delivered` and `read` are preserved as distinct states in local message UI state instead of collapsing to plain `sent`.

### 2026-05-08 - Ingest status idempotency fix

- Updated `ivvlyn-dashboard/src/app/api/internal/ingest/whatsapp/route.ts` status handling:
  - Added strict validation for allowed statuses: `sent`, `delivered`, `read`, `failed`.
  - Fixed idempotency key from `wa:status:<wamid>` to `wa:status:<wamid>:<status>`.
- Why this matters:
  - Previously, once one status event was processed, later progression events for the same message (for example `delivered` then `read`) could be treated as duplicates.
  - Now each status stage is processed once, so receipt progression remains accurate.

### 2026-05-08 - Fast path wired from UI

- Updated thread send flows in `ivvlyn-dashboard/src/components/dashboard/ConversationThread.tsx` to use `dispatch_now`:
  - Manual text sends: `dispatch_now: true`
  - Manual template sends: `dispatch_now: true`
  - Retries: `dispatch_now: true`
- Impact:
  - Human-triggered sends now request immediate dispatch path by default, reducing perceived send latency in the inbox.

### 2026-05-08 - Queue priority hardening

- Added Redis priority lanes in `ivvlyn-dashboard/src/lib/messaging/redis-queue.ts`:
  - Default queue key: `REDIS_OUTBOUND_QUEUE_KEY` (existing behavior)
  - High-priority queue key: `REDIS_OUTBOUND_QUEUE_KEY_HIGH` (default: `<default>:high`)
  - Threshold env: `REDIS_OUTBOUND_HIGH_PRIORITY_MIN` (default: `20`)
- Worker pop behavior now checks high-priority queue first on every pop before default queue.
- Updated enqueue/requeue call sites:
  - `enqueue-internal.ts`: pushes using the job priority from enqueue args.
  - `dead-jobs/route.ts`: manual requeue now pushes high priority (`30`).
  - `campaigns/launch.ts`: campaign jobs explicitly pushed low priority (`2`).
- Result:
  - Manual/human sends and urgent retries are less likely to get delayed behind campaign bursts.

### 2026-05-08 - Deep conversation search (history-aware)

- Added `GET /api/inbox/search-leads` in `ivvlyn-dashboard/src/app/api/inbox/search-leads/route.ts`.
  - Tenant-scoped auth and profile checks.
  - Searches across:
    - historical `conversations.content` (ILIKE)
    - `leads.name`, `leads.phone`, `leads.email`
  - Returns matching `lead_ids` only.
- Updated `ivvlyn-dashboard/src/components/dashboard/conversations/ConversationsClient.tsx`:
  - Added debounced deep-search fetch when query length >= 2.
  - Search result filtering now includes deep history hits in addition to existing name/preview matching.
- Result:
  - Inbox search can find leads by older thread content, not only latest preview.

### 2026-05-08 - Media parity improvement (ingest + render)

- Added shared media utilities in `ivvlyn-dashboard/src/lib/messaging/media-message.ts`:
  - `MEDIA_PREFIX`
  - `encodeMediaMessage(...)`
  - `synthesizeInboundMediaText(...)`
- Updated thread mapping in `ivvlyn-dashboard/src/lib/conversations/thread-map.ts`:
  - If `metadata.media_type` + `metadata.media_url` are present, thread body is synthesized as encoded media payload for rich bubble rendering.
- Updated forwarded ingest in `ivvlyn-dashboard/src/app/api/internal/ingest/whatsapp/route.ts`:
  - Supports optional `media_url` and `media_name` for non-text events.
  - Persists media metadata (`media_type`, `media_url`, `media_name`) for thread rendering.
- Updated Meta webhook parser in `ivvlyn-dashboard/src/app/api/webhooks/meta/route.ts`:
  - Non-text fallback now preserves media captions in message text when available.
- Updated thread UI import in `ivvlyn-dashboard/src/components/dashboard/ConversationThread.tsx` to use shared media prefix/encoder.
- Result:
  - n8n-forwarded media events can render as image/audio/video bubbles in the inbox when URL is provided.
  - Meta non-text messages have better readable fallback text with caption context.

### 2026-05-08 - Takeover contract hardening

- Centralized takeover consistency in `ivvlyn-dashboard/src/lib/leads/takeover-patch.ts`:
  - `updateLeadTakeoverByLeadId(...)` now returns resolved `client_id` + `lead_id` for follow-up syncs.
  - Added `syncLatestConversationTakeoverMetadata(...)` to mirror lead mode into latest conversation metadata:
    - `lead_mode`
    - `human_takeover_active`
    - `takeover_sync_at`
- Updated `PATCH /api/inbox/leads` (`src/app/api/inbox/leads/route.ts`):
  - After mode change, now syncs latest conversation takeover metadata using service role.
- Updated takeover webhook (`src/app/webhook/takeover-handler/route.ts`):
  - After persisting lead takeover state, now also syncs latest conversation metadata.
- Updated admin mode routes to use the same takeover patch path:
  - `src/app/api/admin/leads/set-mode/route.ts` now applies `buildLeadTakeoverPatch` directly and syncs conversation metadata.
  - `src/app/api/admin/leads/bulk-mode/route.ts` now iterates through leads using the same centralized helpers and returns `failed` lead IDs if any.
- Result:
  - Mode/timestamp semantics and conversation takeover flags are now consistent across inbox API, webhook, and admin mode-change paths.

### 2026-05-08 - Messaging observability latency metrics

- Extended `MessagingInsights` in `ivvlyn-dashboard/src/lib/inbox/messaging-insights.ts` with:
  - `avg_enqueue_to_sent_seconds`
  - `p95_enqueue_to_sent_seconds`
  - `delivery_status_freshness_seconds`
- Metrics computation added:
  - Recent sent jobs sample from `outbound_message_jobs` (`created_at` -> `sent_at`) for avg + p95 send latency.
  - Latest outbound delivery update freshness using `conversations.metadata.last_delivery_update` (fallback `updated_at`).
- Updated queue banner in `ivvlyn-dashboard/src/components/dashboard/conversations/ConversationsClient.tsx`:
  - Displays `avg send`, `p95 send`, and `status freshness` alongside existing queue lag.
  - Queue attention threshold now also includes high p95 send latency.
- Result:
  - We now have at-a-glance operational latency telemetry in the main conversations workspace.

### 2026-05-08 - Delivery status order integrity

- Added guarded status progression in `ivvlyn-dashboard/src/lib/messaging/inbound-customer-message.ts`:
  - New `applyConversationDeliveryStatus(...)` enforces monotonic delivery progression.
  - Prevents regressions like `read -> delivered` or `read -> sent` from out-of-order callbacks.
  - Keeps `failed` terminal protection (does not downgrade failed to lower states).
- Updated forwarded status path (`applyForwardedDeliveryStatus`) to use this guarded updater.
- Updated direct Meta webhook status handling in `ivvlyn-dashboard/src/app/api/webhooks/meta/route.ts` to use the same guarded updater.
- Result:
  - Receipt state is now robust against callback ordering issues from provider/webhook retries.

### 2026-05-08 - Inbox UI speed + glassmorphism

- Optimized laggy star/assignment/status interactions in inbox team panel:
  - Updated `ivvlyn-dashboard/src/components/dashboard/conversations/InboxTeamPanel.tsx`.
  - Added local optimistic state for:
    - star (`inbox_starred`)
    - assignee (`assigned_to_user_id`)
    - thread status (`open`/`resolved`)
    - lock indicators (`inbox_locked_until`, `inbox_locked_by`)
  - New callback prop `onLeadPatched(...)` to update parent list state instantly without waiting for full refresh.
- Wired parent list realtime-ish patching:
  - Updated `ivvlyn-dashboard/src/components/dashboard/conversations/ConversationsClient.tsx`.
  - `onLeadPatched(...)` now mutates `listItems` for active lead in place, removing the visible lag on star toggle and related quick actions.
- Applied glassmorphism style pass across inbox surfaces:
  - `ConversationsClient.tsx`: glass background gradients, translucent panels, blur-backed queue header and list shell.
  - `InboxTeamPanel.tsx`: glass panel, controls, notes cards.
  - `ConversationThread.tsx`: glass message container states, composer controls, and template block.
- Result:
  - Star/unstar feels immediate.
  - Inbox now has a cohesive glassmorphism theme with preserved contrast and readability.

### 2026-05-08 - Extra snappiness pass

- Reduced full refresh dependence in inbox interactions:
  - `InboxTeamPanel.tsx` `patchLead(...)` now throws on failure and no longer forces `onLeadUpdated` refresh on every successful patch.
  - Star/assign/resolve/lock are now primarily local-optimistic + parent list patch.
- Optimized mode toggle responsiveness:
  - `ConversationThread.tsx` now supports `onLeadPatched(...)` and performs optimistic mode switch with rollback on failure.
  - `ConversationsClient.tsx` now patches active lead `mode` instantly via this callback.
- Added deep-search activity feedback:
  - `ConversationsClient.tsx` now shows `Searching full history...` while remote history search is in progress.
- Result:
  - Inbox interactions feel more realtime and avoid unnecessary route-level refresh churn.

### 2026-05-08 - Local send unblock (dev session-window bypass)

- Updated `ivvlyn-dashboard/src/app/api/messaging/outbound/enqueue/route.ts`:
  - In non-production (`NODE_ENV !== "production"`), manual WhatsApp text send is no longer blocked by 24-hour customer care window checks.
  - Production behavior remains unchanged and still enforces the session window unless explicit skip env flags are set.
- Why:
  - Local portal testing was getting blocked by session-window validation, preventing quick send verification.

### 2026-05-08 - Sender constraint compatibility fix

- Fixed outbound insert compatibility with legacy `conversations_sender_check` constraints in
  `ivvlyn-dashboard/src/lib/messaging/enqueue-internal.ts`.
- New behavior:
  - Outbound conversation insert now retries with environment-compatible sender candidates when constraint error occurs.
  - Automated path candidates: `vaani_ai`, then `agent`.
  - Manual path candidates: `agent`, then `vaani_human`, then `vaani_ai`.
- Result:
  - Sending no longer fails on environments where `sender='agent'` is not allowed by DB check constraint.

### 2026-05-08 - Blue tick fallback on inbound reply

- Updated `ivvlyn-dashboard/src/lib/messaging/inbound-customer-message.ts`:
  - After inserting an inbound customer message, the latest outbound message for that lead is now marked `read` using guarded delivery-status progression.
- Why:
  - In some environments, provider read callbacks may be delayed/missing.
  - Customer reply proves prior outbound was seen, so this gives practical WhatsApp-like blue tick behavior.

### 2026-05-08 - UI blue tick enforcement from reply

- Updated `ivvlyn-dashboard/src/components/dashboard/ConversationThread.tsx`:
  - Outbound message now shows **Read (blue tick)** when any inbound reply exists after that outbound message timestamp.
  - Applied at UI render level for immediate visibility even if provider `read` callback is not available.

### 2026-05-08 - Unified media + microphone send in portal

- Updated composer in `ivvlyn-dashboard/src/components/dashboard/ConversationThread.tsx`:
  - Replaced separate image/video buttons with one single media button.
  - Single media picker now accepts both `image/*` and `video/*` and routes automatically by MIME type.
  - Added live microphone recording flow:
    - Click mic to start recording.
    - Click stop icon to finish and auto-send voice note.
    - Handles permission-denied/unavailable microphone with inline error text.

### 2026-05-08 - Real WhatsApp media send pipeline

- Extended send-plan parsing in `ivvlyn-dashboard/src/lib/messaging/whatsapp-send-plan.ts`:
  - Added `kind: "media"` plan with `mediaType`, `link`, and optional `caption`.
- Extended worker provider dispatch in `ivvlyn-dashboard/src/lib/messaging/dispatch-batch.ts`:
  - Added `sendWhatsAppMedia(...)` for Graph API media sends (`image`, `video`, `audio`).
- Updated portal composer media enqueue in `ivvlyn-dashboard/src/components/dashboard/ConversationThread.tsx`:
  - Media uploads now enqueue with `whatsapp_kind: "media"` payload metadata.
  - Keeps encoded thread bubble for UI rendering while sending actual media through provider.

### 2026-05-08 - Media preview before send + dispatch compatibility fix

- Updated `ivvlyn-dashboard/src/components/dashboard/ConversationThread.tsx`:
  - File/image/video/audio are now staged first as a pending attachment instead of auto-sending.
  - Added inline preview panel with explicit `Send` and `Cancel` actions.
  - Image preview shows inline image, video preview uses player, voice note preview uses audio controls.
  - Microphone recording now stops into a previewable voice-note draft, then sends only when user confirms.
  - Upload now happens only on confirmed send, so cancel truly cancels transmission.
- Updated `ivvlyn-dashboard/src/lib/messaging/dispatch-batch.ts`:
  - Added fallback lead-phone lookup by `leads.id` when job `lead_id` is UUID-shaped.
  - Kept original lookup by business `lead_id`, then fallback to UUID path.
  - Added matching fallback in SLA clock clear update to avoid no-op updates on UUID-based jobs.
- Result:
  - Media is now confirmation-based in UI and backend dispatch is compatible with both lead-id formats, addressing "filename text sent instead of real media" cases.

### 2026-05-08 - Attachment send progress + media-specific retry UX

- Updated `ivvlyn-dashboard/src/components/dashboard/ConversationThread.tsx`:
  - Added inline attachment send progress states:
    - `Uploading attachment...`
    - `Preparing WhatsApp send...`
  - Added spinner-based visual feedback while attachment send is in progress.
  - Added media-aware failed-message retry labeling:
    - Failed media bubbles now show `Retry media`.
    - Failed text/template messages keep `Retry`.
  - Added retry-in-flight state with disabled button + `Retrying...` spinner to prevent duplicate retry taps.
- Result:
  - Users get clearer feedback during attachment transmission and a more explicit recovery path for failed media sends.

### 2026-05-08 - Mobile-first dashboard revamp (phase 1 foundation)

- Updated shell/navigation for mobile responsiveness:
  - `ivvlyn-dashboard/src/components/layout/DashboardShellClient.tsx`
  - `ivvlyn-dashboard/src/components/layout/Sidebar.tsx`
  - `ivvlyn-dashboard/src/components/layout/Topbar.tsx`
  - Added mobile sidebar drawer with overlay, compact topbar controls, and responsive content spacing.
- Updated conversations to phone-native workflow:
  - `ivvlyn-dashboard/src/components/dashboard/conversations/ConversationsClient.tsx`
  - Added mobile list -> thread flow with back navigation.
  - Added mobile actions panel (bottom sheet) for team inbox controls (lock/star/assign/resolve).
  - Preserved desktop multi-column behavior.
- Applied responsive polish to additional dashboard surfaces:
  - `ivvlyn-dashboard/src/components/dashboard/ClientDashboardView.tsx`
  - `ivvlyn-dashboard/src/components/dashboard/campaigns/CampaignsClient.tsx`
  - `ivvlyn-dashboard/src/components/dashboard/messaging/MessagingOpsClient.tsx`
  - `ivvlyn-dashboard/src/components/dashboard/settings/SettingsClient.tsx`
  - Improved small-screen spacing, stacking behavior, and horizontal table handling.
- Result:
  - Dashboard navigation and inbox workflows are significantly more usable on mobile while keeping premium glass styling and desktop parity.

### 2026-05-08 - Mobile-first dashboard revamp (phase 2 precision polish)

- Refined touch ergonomics in core inbox controls:
  - `ivvlyn-dashboard/src/components/dashboard/ConversationThread.tsx`
  - `ivvlyn-dashboard/src/components/dashboard/conversations/InboxTeamPanel.tsx`
  - Increased input/button hit areas and compact spacing for easier one-handed interactions.
- Extended responsive headers/spacing across remaining dashboard routes:
  - `ivvlyn-dashboard/src/app/dashboard/page.tsx`
  - `ivvlyn-dashboard/src/app/dashboard/leads/page.tsx`
  - `ivvlyn-dashboard/src/app/dashboard/campaigns/page.tsx`
  - `ivvlyn-dashboard/src/app/dashboard/analytics/page.tsx`
  - `ivvlyn-dashboard/src/app/dashboard/visits/page.tsx`
  - `ivvlyn-dashboard/src/app/dashboard/crm-sync/page.tsx`
  - `ivvlyn-dashboard/src/app/dashboard/settings/page.tsx`
- Improved mobile data-density and chart readability:
  - `ivvlyn-dashboard/src/components/dashboard/analytics/AnalyticsCharts.tsx`
  - `ivvlyn-dashboard/src/components/dashboard/visits/SiteVisitsClient.tsx`
  - `ivvlyn-dashboard/src/components/dashboard/crm/CrmSyncClient.tsx`
  - Tuned chart heights, card spacing, and form/search control sizes for phone layouts.
- Result:
  - The whole `/dashboard/*` experience is now more consistent, faster-feeling, and visually polished on mobile while preserving desktop behavior.

### 2026-05-08 - Device readiness QA sweep (execution validation)

- Ran full quality checks after responsive/performance changes:
  - `npm --prefix "./ivvlyn-dashboard" run lint`
  - `npm --prefix "./ivvlyn-dashboard" run build`
- Fixed strict lint blockers found during QA:
  - Removed impure render-time timestamp usage in:
    - `ivvlyn-dashboard/src/app/dashboard/conversations/page.tsx`
    - `ivvlyn-dashboard/src/components/dashboard/visits/SiteVisitsClient.tsx`
  - Removed set-state-in-effect lint blockers by refactoring local override state patterns in:
    - `ivvlyn-dashboard/src/components/dashboard/conversations/InboxTeamPanel.tsx`
    - `ivvlyn-dashboard/src/components/dashboard/messaging/MessagingOpsClient.tsx`
- Result:
  - Build passes successfully.
  - Lint passes with no errors (warnings remain in unrelated legacy files).

### 2026-05-08 - Mobile frame overflow hotfix (dashboard home)

- Fixed phone-frame overflow on key home widgets:
  - `ivvlyn-dashboard/src/components/dashboard/LeadPipeline.tsx`
    - Switched to `3x2` stage grid on small screens (instead of forced 6 columns).
    - Reduced mobile card/number sizing and added container overflow guards.
  - `ivvlyn-dashboard/src/components/dashboard/LiveInbox.tsx`
    - Tightened right meta block spacing (time/status/unread) for narrow screens.
    - Added min-width safeguards so rows stay inside card bounds.
  - `ivvlyn-dashboard/src/components/dashboard/SiteVisitsTable.tsx`
    - Added internal horizontal scroll container for 5-column table while preventing page-level overflow.
- Validation:
  - Re-ran lint; no errors introduced.
- Result:
  - Dashboard cards no longer spill outside the mobile viewport and remain readable.

## Pending (Execution Order)

- [ ] Add stronger queue-priority handling for user-triggered messages vs background jobs.
- [ ] Make read/delivered/failed ticks fully visible in thread bubbles.
- [ ] Improve media bubble rendering beyond generic placeholders.
- [ ] Add deeper conversation search (not just name/preview).
- [ ] Finalize one takeover contract and enforce it in automation branches.
- [ ] Tighten n8n forwarding guardrails for status + message paths.
- [ ] Add operational latency metrics (enqueue->sent, status lag, webhook lag).

## Notes

- Continue updating this file after each implementation chunk.
- End-of-day closure summary will be appended when user says: "we are done for today".
