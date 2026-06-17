"use client";

import type { ClientCostRow } from "@/lib/admin/platform-overview";
import { formatInr } from "@/lib/admin/platform-overview";
import Link from "next/link";
import { cn } from "@/lib/utils";

type Props = {
  clients: ClientCostRow[];
  monthLabel: string;
};

function marginClass(margin: number) {
  if (margin >= 0) return "text-emerald-400";
  return "text-red-400";
}

export default function AdminClientCostTable({ clients, monthLabel }: Props) {
  if (!clients.length) {
    return (
      <div className="rounded-xl border border-[#1A1A1A] bg-[#0D0D0D] p-6 text-[13px] text-[#737373]">
        No clients yet. Add a client to start tracking costs.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-[#1A1A1A] bg-[#0D0D0D]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1A1A1A] px-4 py-3 sm:px-5">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#555]">Cost by client</div>
          <p className="mt-0.5 text-[12px] text-[#737373]">{monthLabel} · Claude, WhatsApp & SMS</p>
        </div>
        <Link
          href="/admin/credits"
          className="text-[12px] font-medium text-violet-300 transition-colors hover:text-violet-200"
        >
          Full credits →
        </Link>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-[#1A1A1A] text-[10px] uppercase tracking-[0.12em] text-[#555]">
              <th className="px-4 py-3 font-semibold sm:px-5">Client</th>
              <th className="px-3 py-3 font-semibold">Leads MTD</th>
              <th className="px-3 py-3 font-semibold">Claude</th>
              <th className="px-3 py-3 font-semibold">Tokens</th>
              <th className="px-3 py-3 font-semibold">WA / SMS</th>
              <th className="px-3 py-3 font-semibold">Total cost</th>
              <th className="px-3 py-3 font-semibold">₹ / lead</th>
              <th className="px-3 py-3 font-semibold">Margin</th>
              <th className="px-4 py-3 font-semibold sm:px-5">Credits</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1A1A1A]">
            {clients.map((c) => (
              <tr key={c.clientId} className="transition-colors hover:bg-white/[0.02]">
                <td className="px-4 py-3 sm:px-5">
                  <Link
                    href={`/admin/tenant/${encodeURIComponent(c.clientId)}`}
                    className="group block min-w-0"
                  >
                    <div className="truncate font-medium text-white group-hover:text-violet-200">{c.businessName}</div>
                    <div className="mt-0.5 text-[11px] capitalize text-[#555]">{c.status}</div>
                  </Link>
                </td>
                <td className="px-3 py-3 text-white">{c.leadsMtd}</td>
                <td className="px-3 py-3">
                  <div className="text-white">{c.claudeCalls}</div>
                  <div className="text-[11px] text-[#737373]">{formatInr(c.claudeCostInr)}</div>
                </td>
                <td className="px-3 py-3 text-[#9ca3af]">{c.tokens.toLocaleString("en-IN")}</td>
                <td className="px-3 py-3 text-[#9ca3af]">
                  {c.waMessages} / {c.smsMessages}
                </td>
                <td className="px-3 py-3 font-medium text-white">{formatInr(c.totalCostInr)}</td>
                <td className="px-3 py-3">
                  <span
                    className={cn(
                      "font-medium",
                      c.costPerLeadInr > 80 ? "text-amber-400" : c.costPerLeadInr > 40 ? "text-orange-300" : "text-sky-300",
                    )}
                  >
                    {c.leadsMtd > 0 ? formatInr(c.costPerLeadInr) : "—"}
                  </span>
                </td>
                <td className={cn("px-3 py-3 font-medium", marginClass(c.marginInr))}>{formatInr(c.marginInr)}</td>
                <td className="px-4 py-3 sm:px-5">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[#1A1A1A]">
                      <div
                        className={cn(
                          "h-full rounded-full",
                          c.leadCreditPct >= 100 ? "bg-red-500" : c.leadCreditPct >= 80 ? "bg-amber-500" : "bg-violet-500",
                        )}
                        style={{ width: `${Math.min(100, c.leadCreditPct)}%` }}
                      />
                    </div>
                    <span className="text-[11px] text-[#737373]">
                      {c.leadCreditUsed}/{c.leadCreditLimit}
                    </span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
