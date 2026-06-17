"use client";

import type { Client } from "@/lib/types";
import { formatInr } from "@/lib/admin/platform-overview";
import { Building2, BookOpen, Hospital, Sparkles, Utensils } from "lucide-react";
import StatusPill from "@/components/shared/StatusPill";
import AgentBadge from "@/components/shared/AgentBadge";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";
import { useAdminContext } from "./AdminContext";

type Props = {
  client: Client;
  leadsToday: number;
  hotLeads: number;
  messagesToday: number;
  totalCostInr?: number;
  costPerLeadInr?: number;
  marginInr?: number;
  leadCreditPct?: number;
};

function agentIcon(agentType: Client["agent_type"]) {
  const cls = "h-4 w-4 text-violet-300";
  switch (agentType) {
    case "vaani":
      return <Building2 className={cls} />;
    case "nova":
      return <Hospital className={cls} />;
    case "kira":
      return <BookOpen className={cls} />;
    case "zane":
      return <Utensils className={cls} />;
    default:
      return <Sparkles className={cls} />;
  }
}

function agentDotColor(agentType: Client["agent_type"]) {
  switch (agentType) {
    case "vaani":
      return "bg-[#16A34A]";
    case "nova":
      return "bg-[#3B82F6]";
    case "kira":
      return "bg-[#D97706]";
    case "zane":
      return "bg-[#A855F7]";
    default:
      return "bg-zinc-500";
  }
}

export default function ClientCard({
  client,
  leadsToday,
  hotLeads,
  messagesToday,
  totalCostInr,
  costPerLeadInr,
  marginInr,
  leadCreditPct,
}: Props) {
  const router = useRouter();
  const { setActiveClientId } = useAdminContext();

  function select() {
    setActiveClientId(client.id);
    router.push(`/admin/tenant/${encodeURIComponent(client.id)}`);
  }

  const hasWA = !!client.whatsapp_phone_id;
  const hasIG = !!client.instagram_page_id;

  const badgeLabel = `${client.agent_type === "vaani" ? "Vaani" : client.agent_type === "nova" ? "Nova" : client.agent_type === "kira" ? "Kira" : client.agent_type === "zane" ? "Zane" : "Custom"} · ${client.industry}`;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={select}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") select();
      }}
      className={cn(
        "cursor-pointer rounded-xl border border-[#1A1A1A] bg-[#0D0D0D] p-5 transition-all duration-200",
        "hover:border-violet-500/40 hover:bg-[#111111]",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#252525] bg-[#111111]">
          {agentIcon(client.agent_type)}
        </div>
        <StatusPill status={client.status} />
      </div>

      <div className="mt-4">
        <div className="truncate text-[16px] font-medium text-white">{client.business_name}</div>
        <div className="mt-1 truncate text-[13px] text-[#737373]">{client.industry}</div>
        <div className="mt-3">
          <AgentBadge agentType={client.agent_type} label={badgeLabel} />
        </div>
      </div>

      {typeof totalCostInr === "number" ? (
        <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg border border-[#1A1A1A] bg-black/40 p-3">
          <div>
            <div className="text-[14px] font-medium text-pink-300">{formatInr(totalCostInr, 0)}</div>
            <div className="mt-0.5 text-[9px] uppercase tracking-wider text-[#555]">Cost MTD</div>
          </div>
          <div>
            <div className="text-[14px] font-medium text-sky-300">
              {costPerLeadInr && costPerLeadInr > 0 ? formatInr(costPerLeadInr) : "—"}
            </div>
            <div className="mt-0.5 text-[9px] uppercase tracking-wider text-[#555]">Per lead</div>
          </div>
          <div>
            <div className={cn("text-[14px] font-medium", (marginInr ?? 0) >= 0 ? "text-emerald-400" : "text-red-400")}>
              {typeof marginInr === "number" ? formatInr(marginInr, 0) : "—"}
            </div>
            <div className="mt-0.5 text-[9px] uppercase tracking-wider text-[#555]">Margin</div>
          </div>
        </div>
      ) : null}

      <div className="mt-4 flex items-center gap-3 text-white">
        <div className="flex-1">
          <div className="text-[16px] font-light leading-none">{leadsToday}</div>
          <div className="mt-1 text-[10px] uppercase tracking-[0.1em] text-[#555]">Leads today</div>
        </div>
        <div className="h-10 w-px bg-[#1A1A1A]" />
        <div className="flex-1">
          <div className="text-[16px] font-light leading-none">{hotLeads}</div>
          <div className="mt-1 text-[10px] uppercase tracking-[0.1em] text-[#555]">Hot leads</div>
        </div>
        <div className="h-10 w-px bg-[#1A1A1A]" />
        <div className="flex-1">
          <div className="text-[16px] font-light leading-none">{messagesToday}</div>
          <div className="mt-1 text-[10px] uppercase tracking-[0.1em] text-[#555]">Messages</div>
        </div>
      </div>

      {typeof leadCreditPct === "number" ? (
        <div className="mt-4">
          <div className="mb-1 flex justify-between text-[10px] uppercase tracking-wider text-[#555]">
            <span>Lead credits</span>
            <span>{leadCreditPct}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[#1A1A1A]">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                leadCreditPct >= 100 ? "bg-red-500" : leadCreditPct >= 80 ? "bg-amber-500" : "bg-violet-500",
              )}
              style={{ width: `${Math.min(100, leadCreditPct)}%` }}
            />
          </div>
        </div>
      ) : null}

      <div className="mt-4 flex items-center gap-2">
        {hasWA ? (
          <span className="inline-flex items-center gap-2 rounded-full border border-[#10311f] bg-[#0D2818] px-3 py-1 text-[11px] text-[#16A34A]">
            <span className={`h-2.5 w-2.5 rounded-full ${agentDotColor("vaani")}`} aria-hidden="true" />
            WA
          </span>
        ) : null}
        {hasIG ? (
          <span className="inline-flex items-center gap-2 rounded-full border border-[#12304f] bg-[#0D1A2A] px-3 py-1 text-[11px] text-[#3B82F6]">
            <span className="h-2.5 w-2.5 rounded-full bg-[#3B82F6]" aria-hidden="true" />
            IG
          </span>
        ) : null}
      </div>

      <div className="mt-5 text-[12px] font-medium text-violet-300 transition-colors hover:text-violet-200">
        View Dashboard →
      </div>
    </div>
  );
}
