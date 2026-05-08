import type { SupabaseClient } from "@supabase/supabase-js";
import { mergeConversationMetadata } from "@/lib/conversations/merge-metadata";

/** Matches admin bulk-mode semantics: human → `takeover_at`, ai → `handback_at`. */
export function buildLeadTakeoverPatch(
  mode: "ai" | "human",
  opts?: { assigned_to?: string | null; assigned_to_user_id?: string | null }
): Record<string, unknown> {
  const now = new Date().toISOString();
  if (mode === "human") {
    return {
      mode: "human",
      takeover_at: now,
      ...(opts?.assigned_to ? { assigned_to: opts.assigned_to } : {}),
      ...(opts?.assigned_to_user_id !== undefined && opts?.assigned_to_user_id !== null
        ? { assigned_to_user_id: opts.assigned_to_user_id }
        : {}),
    };
  }
  return {
    mode: "ai",
    handback_at: now,
  };
}

export async function updateLeadTakeoverByLeadId(
  svc: SupabaseClient,
  leadIdText: string,
  patch: Record<string, unknown>
): Promise<{ ok: true; client_id: string; lead_id: string } | { ok: false; error: string }> {
  const { data: row, error: fetchErr } = await svc
    .from("leads")
    .select("lead_id, client_id")
    .eq("lead_id", leadIdText)
    .maybeSingle();
  if (fetchErr) return { ok: false, error: fetchErr.message };
  const lead = row as { lead_id?: string; client_id?: string } | null;
  if (!lead?.lead_id || !lead.client_id) return { ok: false, error: "lead not found" };

  const { error } = await svc.from("leads").update(patch).eq("lead_id", leadIdText);
  if (error) return { ok: false, error: error.message };
  return { ok: true, client_id: lead.client_id, lead_id: lead.lead_id };
}

/**
 * Keep latest thread metadata aligned with lead takeover mode so automation/UI can branch consistently.
 */
export async function syncLatestConversationTakeoverMetadata(
  svc: SupabaseClient,
  clientId: string,
  leadId: string,
  mode: "ai" | "human"
): Promise<void> {
  const { data: latest } = await svc
    .from("conversations")
    .select("id")
    .eq("client_id", clientId)
    .eq("lead_id", leadId)
    .order("timestamp", { ascending: false })
    .limit(1)
    .maybeSingle();

  const conversationId = (latest as { id?: string } | null)?.id;
  if (!conversationId) return;
  await mergeConversationMetadata(svc, conversationId, {
    lead_mode: mode,
    human_takeover_active: mode === "human",
    takeover_sync_at: new Date().toISOString(),
  });
}
