import type { SupabaseClient } from "@supabase/supabase-js";
import { CONVERSATIONS_THREAD_SELECT } from "@/lib/conversations/conversations-select";
import { fetchN8nMessagesForLeadKeys, mergeThreadMessagesByTime, n8nMessageToThreadMessage } from "@/lib/conversations/n8n-messages";
import { rowToThreadMessage, type ConversationRowInput } from "@/lib/conversations/thread-map";
import type { ThreadMessageShape } from "@/lib/conversations/thread-map";

/** Load inbox thread: `conversations` rows (tenant-scoped client) + `messages` (n8n) merged. */
export async function loadMergedThreadForLead(
  supabase: SupabaseClient,
  svc: SupabaseClient | null,
  clientId: string,
  leadId: string
): Promise<ThreadMessageShape[]> {
  const { data: threadRows } = await supabase
    .from("conversations")
    .select(CONVERSATIONS_THREAD_SELECT)
    .eq("client_id", clientId)
    .eq("lead_id", leadId)
    .order("timestamp", { ascending: true, nullsFirst: true })
    .limit(200);

  let threadMessages = (threadRows ?? []).map((r) => rowToThreadMessage(r as ConversationRowInput));

  if (svc) {
    const { data: lr } = await supabase
      .from("leads")
      .select("id, lead_id")
      .eq("client_id", clientId)
      .eq("lead_id", leadId)
      .maybeSingle();
    const lrTyped = lr as { id?: string; lead_id?: string } | null;
    const mergeKeys = [leadId, lrTyped?.id].filter(Boolean) as string[];
    const n8nRows = await fetchN8nMessagesForLeadKeys(svc, mergeKeys);
    const n8nThread = n8nRows.map((r, i) => n8nMessageToThreadMessage(r, i));
    threadMessages = mergeThreadMessagesByTime(threadMessages, n8nThread);
  }

  return threadMessages;
}
