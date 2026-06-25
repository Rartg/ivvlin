import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import type { ThreadMessage } from "@/components/dashboard/ConversationThread";
import type { TeamMember } from "@/components/dashboard/conversations/InboxTeamPanel";
import ConversationsClient from "@/components/dashboard/conversations/ConversationsClient";
import { parseInboxFilter } from "@/lib/conversations/inbox-filter";
import { fetchInboxList } from "@/lib/conversations/load-inbox-list";
import { loadMergedThreadForLead } from "@/lib/conversations/load-thread";

export default async function ConversationsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return (
      <div className="p-8 text-white">
        <div className="text-[20px] font-medium">Conversations</div>
        <div className="text-[13px] mt-2 text-[#999]">Configure Supabase env vars to load real data.</div>
      </div>
    );
  }

  const { data: authData } = await supabase.auth.getUser();
  const user = authData.user;
  if (!user) {
    return (
      <div className="p-8 text-white">
        <div className="text-[20px] font-medium">Conversations</div>
        <div className="text-[13px] mt-2 text-[#999]">Please sign in again.</div>
      </div>
    );
  }

  const resolved = searchParams ? await searchParams : undefined;
  const leadIdParam = resolved?.leadId;
  const activeLeadId = typeof leadIdParam === "string" ? leadIdParam : null;
  const filterRaw = resolved?.filter;
  const filterStr = typeof filterRaw === "string" ? filterRaw : "all";
  const inboxFilter = parseInboxFilter(filterStr);

  const { data: profile } = await supabase
    .from("profiles")
    .select("client_id")
    .eq("id", user.id)
    .maybeSingle();

  const clientId = (profile as { client_id?: string | null } | null)?.client_id ?? null;
  if (!clientId) {
    return (
      <div className="p-8 text-white">
        <div className="text-[20px] font-medium">Conversations</div>
        <div className="mt-2 text-[13px] text-[#999]">No client linked to this account.</div>
      </div>
    );
  }

  const { team, items, resolvedActiveLeadId } = await fetchInboxList(supabase, clientId, activeLeadId);

  let threadMessages: ThreadMessage[] = [];
  if (resolvedActiveLeadId) {
    const activeItem = items.find((i) => i.lead_id === resolvedActiveLeadId);
    const svc = createServiceRoleClient();
    try {
      threadMessages = (await loadMergedThreadForLead(
        supabase,
        svc,
        clientId,
        resolvedActiveLeadId,
        activeItem?.lead_uuid ?? null,
      )) as ThreadMessage[];
    } catch {
      threadMessages = [];
    }
  }

  return (
    <ConversationsClient
      clientId={clientId}
      items={items}
      activeLeadId={resolvedActiveLeadId}
      threadMessages={threadMessages}
      team={team as TeamMember[]}
      currentUserId={user.id}
      inboxFilter={inboxFilter}
    />
  );
}
