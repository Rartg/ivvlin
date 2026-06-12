"use client";

import { useAdminContext } from "./AdminContext";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ChevronDown } from "lucide-react";
import type { Client } from "@/lib/types";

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

function statusDotColor(status: string | null | undefined) {
  const s = status ?? "";
  if (s === "active") return "bg-[#16A34A]";
  if (s === "paused") return "bg-[#888888]";
  return "bg-[#D97706]";
}

type Props = {
  clients: Client[];
};

export default function ClientSwitcher({ clients }: Props) {
  const { activeClientId, setActiveClientId } = useAdminContext();

  const selectedClient = clients.find((c) => c.id === activeClientId) ?? null;
  const label = selectedClient ? selectedClient.business_name : null;

  return (
    <div className="space-y-2">
      <div className="text-[10px] uppercase tracking-[0.12em] text-[#555]">Viewing</div>

      <DropdownMenu>
        <DropdownMenuTrigger
          className={cn(
            buttonVariants({ variant: "ghost", size: "default" }),
            "h-auto w-full justify-between rounded-lg border border-[#1A1A1A] bg-[#0D0D0D] px-3 py-2.5 text-[13px] text-white hover:bg-white/[0.04] hover:text-white",
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${selectedClient ? agentDotColor(selectedClient.agent_type) : "bg-zinc-500"}`}
              aria-hidden="true"
            />
            <span className="truncate">{selectedClient ? label : "All Clients Overview"}</span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-[#555]" />
        </DropdownMenuTrigger>

        <DropdownMenuContent className="max-h-[300px] w-[280px] overflow-y-auto rounded-lg border border-[#252525] bg-[#111111] p-1 text-white shadow-lg">
          <DropdownMenuItem
            className="rounded-md px-2.5 py-2 text-[13px] text-white focus:bg-white/[0.06]"
            onSelect={(e) => {
              e.preventDefault();
              setActiveClientId(null);
              window.location.href = "/admin";
            }}
          >
            <span className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-zinc-500" aria-hidden="true" />
              <span className="font-medium">All Clients Overview</span>
            </span>
          </DropdownMenuItem>

          <DropdownMenuSeparator className="my-1 bg-[#252525]" />

          {clients.map((c) => {
            const isSelected = c.id === activeClientId;
            return (
              <DropdownMenuItem
                key={c.id}
                className={cn(
                  "rounded-md px-2.5 py-2 text-[13px] focus:bg-white/[0.06]",
                  isSelected ? "bg-white/[0.06] text-white" : "text-[#bbb]",
                )}
                onSelect={(e) => {
                  e.preventDefault();
                  setActiveClientId(c.id);
                  window.location.href = `/admin/tenant/${encodeURIComponent(c.id)}`;
                }}
              >
                <span className="flex w-full items-center gap-2">
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${agentDotColor(c.agent_type)}`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {c.name} · {c.business_name}
                    </span>
                  </span>
                  <span className={`h-2 w-2 rounded-full ${statusDotColor(c.status)}`} aria-hidden="true" />
                </span>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
