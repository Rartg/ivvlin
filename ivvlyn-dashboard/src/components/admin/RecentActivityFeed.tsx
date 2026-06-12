import { formatDistanceToNow } from "date-fns";
import type { Client } from "@/lib/types";

type ActivityRow = {
  id: string;
  created_at: string;
  type: string | null;
  channel: string | null;
  direction: string | null;
  clientBusinessName: string | null;
  leadName: string | null;
};

type Props = {
  items: ActivityRow[];
  clients: Client[];
};

function channelDot(channel: string | null | undefined) {
  const ch = (channel ?? "").toLowerCase();
  if (ch.includes("instagram")) return "bg-[#3B82F6]";
  if (ch.includes("whatsapp")) return "bg-[#16A34A]";
  return "bg-[#555]";
}

export default function RecentActivityFeed({ items }: Props) {
  return (
    <div className="mt-6">
      <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#555]">
        Recent across all clients
      </div>
      <div className="mt-4 overflow-hidden rounded-xl border border-[#1A1A1A] bg-[#0D0D0D] divide-y divide-[#1A1A1A]">
        {items.length === 0 ? (
          <div className="p-5 text-[13px] text-[#737373]">No activity yet.</div>
        ) : (
          items.map((a) => {
            const timeAgo = formatDistanceToNow(new Date(a.created_at), { addSuffix: false });
            return (
              <div key={a.id} className="flex items-start gap-3 px-4 py-3">
                <div className={`mt-1 h-3.5 w-3.5 rounded-full ${channelDot(a.channel)}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-white">
                    {(a.clientBusinessName ?? "Client") + " · " + (a.leadName ?? "Lead")}
                  </div>
                  <div className="mt-1 text-[12px] text-[#737373]">{(a.type ?? "Activity").slice(0, 80)}</div>
                </div>
                <div className="shrink-0 whitespace-nowrap text-[11px] text-[#555]">{timeAgo} ago</div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
