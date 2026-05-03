/**
 * Select lists must match live `public.conversations` columns.
 * Requesting non-existent columns makes PostgREST return 400.
 */
export const CONVERSATIONS_LIST_SELECT =
  "lead_id, content, timestamp, channel, direction, metadata, conversation_status" as const;

export const CONVERSATIONS_THREAD_SELECT =
  "id, lead_id, channel, direction, sender, content, timestamp, metadata, client_id, conversation_status, lifecycle_state" as const;
