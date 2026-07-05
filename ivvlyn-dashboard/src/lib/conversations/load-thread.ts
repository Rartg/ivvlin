import type { SupabaseClient } from "@supabase/supabase-js";
import { CONVERSATIONS_THREAD_SELECT } from "@/lib/conversations/conversations-select";
import { fetchN8nMessagesForLeadKeys, mergeThreadMessagesByTime, n8nMessageToThreadMessage } from "@/lib/conversations/n8n-messages";
import { rowToThreadMessage, isInternalInboxMarker, type ConversationRowInput } from "@/lib/conversations/thread-map";
import type { ThreadMessageShape } from "@/lib/conversations/thread-map";
import { formatMessageBodyForDisplay } from "@/lib/messaging/format-message-body";

const FOLLOWUP_ACTIVITY_TYPES = [
  "whatsapp_properties",
  "whatsapp_urgent",
  "whatsapp_social_proof",
  "whatsapp_comparison",
  "whatsapp_breakup",
  "email_comparison",
  "reminder_24hr",
  "reminder_2hr",
  "post_visit_followup",
  "sms_urgent",
] as const;

function activityToThreadMessage(
  row: {
    id: string;
    timestamp?: string | null;
    created_at?: string | null;
    content?: string | null;
    channel?: string | null;
    direction?: string | null;
    type?: string | null;
  },
  idx: number,
): ThreadMessageShape | null {
  const body = formatMessageBodyForDisplay(String(row.content ?? "").trim());
  if (!body) return null;
  const created = row.timestamp ?? row.created_at ?? new Date().toISOString();
  const dir = String(row.direction ?? "").toLowerCase();
  const direction: "inbound" | "outbound" = dir === "inbound" ? "inbound" : "outbound";
  return {
    id: `activity:${row.id}:${idx}`,
    created_at: created,
    direction,
    message: body,
    is_automated: true,
    channel: (row.channel as ThreadMessageShape["channel"]) ?? "whatsapp",
    status: null,
    lifecycle_state: row.type ?? undefined,
  };
}

/** Load inbox thread: `conversations` + `messages` + follow-up `activities` merged. */
export async function loadMergedThreadForLead(
  supabase: SupabaseClient,
  svc: SupabaseClient | null,
  clientId: string,
  leadId: string,
  leadUuid?: string | null,
): Promise<ThreadMessageShape[]> {
  const convPromise = supabase
    .from("conversations")
    .select(CONVERSATIONS_THREAD_SELECT)
    .eq("client_id", clientId)
    .eq("lead_id", leadId)
    .order("timestamp", { ascending: true, nullsFirst: true })
    .limit(150);

  const leadPromise =
    leadUuid
      ? Promise.resolve({ data: { id: leadUuid, lead_id: leadId } })
      : supabase
          .from("leads")
          .select("id, lead_id")
          .eq("client_id", clientId)
          .eq("lead_id", leadId)
          .maybeSingle();

  const db = svc ?? supabase;
  // Follow-up rows are often inserted by n8n without client_id; RLS hides them from the user client.
  const activityPromise = db
    .from("activities")
    .select("id, timestamp, created_at, content, channel, direction, type")
    .eq("lead_id", leadId)
    .in("type", [...FOLLOWUP_ACTIVITY_TYPES])
    .order("timestamp", { ascending: true, nullsFirst: true })
    .limit(80);

  const [convRes, leadRes, activityRes] = await Promise.all([convPromise, leadPromise, activityPromise]);

  const lrTyped = leadRes.data as { id?: string; lead_id?: string } | null;
  const mergeKeys = [leadId, lrTyped?.id].filter(Boolean) as string[];
  const n8nRows = await fetchN8nMessagesForLeadKeys(db, mergeKeys);
  const n8nThread = n8nRows
    .map((r, i) => n8nMessageToThreadMessage(r, i))
    .filter((m): m is ThreadMessageShape => m != null);
  const hasN8nMessages = n8nThread.length > 0;

  let threadMessages = ((convRes.data ?? []) as ConversationRowInput[])
    .filter((r) => !isInternalInboxMarker(r))
    .filter((r) => {
      if (!hasN8nMessages) return true;
      const dir = String(r.direction ?? "").toLowerCase();
      // Inbound customer text lives in `messages` — conversations duplicates Meta/legacy rows.
      return dir !== "inbound";
    })
    .map((r) => rowToThreadMessage(r));

  threadMessages = mergeThreadMessagesByTime(threadMessages, n8nThread);

  const activityThread = ((activityRes.data ?? []) as Array<{
    id: string;
    timestamp?: string | null;
    created_at?: string | null;
    content?: string | null;
    channel?: string | null;
    direction?: string | null;
    type?: string | null;
  }>)
    .map((r, i) => activityToThreadMessage(r, i))
    .filter((m): m is ThreadMessageShape => m != null);
  threadMessages = mergeThreadMessagesByTime(threadMessages, activityThread);

  return threadMessages;
}
