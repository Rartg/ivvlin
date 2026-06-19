import type { SupabaseClient } from "@supabase/supabase-js";
import { CONVERSATIONS_THREAD_SELECT } from "@/lib/conversations/conversations-select";
import { fetchN8nMessagesForLeadKeys, mergeThreadMessagesByTime, n8nMessageToThreadMessage } from "@/lib/conversations/n8n-messages";
import { rowToThreadMessage, isInternalInboxMarker, type ConversationRowInput } from "@/lib/conversations/thread-map";
import type { ThreadMessageShape } from "@/lib/conversations/thread-map";

/** Load inbox thread: `conversations` rows (tenant-scoped client) + `messages` (n8n) merged. */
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

  const [convRes, leadRes] = await Promise.all([convPromise, leadPromise]);

  let threadMessages = ((convRes.data ?? []) as ConversationRowInput[])
    .filter((r) => !isInternalInboxMarker(r))
    .map((r) => rowToThreadMessage(r));

  const lrTyped = leadRes.data as { id?: string; lead_id?: string } | null;
  const mergeKeys = [leadId, lrTyped?.id].filter(Boolean) as string[];
  const db = svc ?? supabase;
  const n8nRows = await fetchN8nMessagesForLeadKeys(db, mergeKeys);
  const n8nThread = n8nRows
    .map((r, i) => n8nMessageToThreadMessage(r, i))
    .filter((m): m is ThreadMessageShape => m != null);
  threadMessages = mergeThreadMessagesByTime(threadMessages, n8nThread);

  return threadMessages;
}
