"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import RelativeTime from "@/components/ui/relative-time";
import { motion } from "framer-motion";
import { useDashboardTheme } from "@/contexts/DashboardThemeContext";
import { dashAvatarBg, dashFaint, dashPanel, dashRowBorder, dashRowHover, dashTextWhite } from "@/lib/dashboard/theme-classes";
import { cn } from "@/lib/utils";
import type { LeadItem } from "@/lib/mock-data";
import { leadInitials } from "@/lib/format/lead-initials";
import LeadStatusPill from "@/components/dashboard/LeadStatusPill";
import { adminConversationsHref } from "@/lib/dashboard/admin-tenant-links";

type Props = {
  leads: LeadItem[];
  delay?: number;
  adminClientId?: string | null;
};

export default function LiveInbox({ leads, delay = 0, adminClientId }: Props) {
  const router = useRouter();
  const { isLight } = useDashboardTheme();
  const [selectedLead, setSelectedLead] = useState<LeadItem | null>(null);
  const [showAll, setShowAll] = useState(false);

  function openConversation(leadId: string) {
    const href = adminClientId
      ? adminConversationsHref(adminClientId, { leadId })
      : `/dashboard/conversations?leadId=${encodeURIComponent(leadId)}`;
    router.push(href);
  }

  return (
    <>
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: "easeOut", delay }}
        className={cn(dashPanel(isLight), "overflow-hidden p-4 sm:p-7")}
      >
        <div className="flex items-center justify-between">
          <p className={cn("text-[13px]", dashTextWhite(isLight))}>Live Inbox</p>
          <button
            type="button"
            onClick={() =>
              router.push(
                adminClientId ? adminConversationsHref(adminClientId) : "/dashboard/conversations",
              )
            }
            className={cn("text-[11px] transition-colors duration-150", dashFaint(isLight), isLight ? "hover:text-[#0A0A0A]" : "hover:text-white")}
          >
            View all →
          </button>
        </div>

        <div className="mt-3">
          {leads.map((lead) => (
            <button
              key={lead.id}
              type="button"
              onClick={() => openConversation(lead.id)}
              className={cn(
                "flex w-full min-w-0 cursor-pointer items-center justify-between border-b px-1 py-3 text-left transition-colors duration-150",
                dashRowBorder(isLight),
                dashRowHover(isLight),
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[12px]", dashAvatarBg(isLight))} suppressHydrationWarning>
                  {leadInitials(lead.name)}
                </div>
                <div className="min-w-0">
                  <p className={cn("truncate text-[13px]", dashTextWhite(isLight))}>{lead.name}</p>
                  <p className={cn("truncate text-[12px]", dashFaint(isLight))}>{lead.lastMessage}</p>
                </div>
              </div>
              <div className="ml-2 flex shrink-0 items-center gap-1.5 sm:ml-3 sm:gap-2">
                <div className="flex flex-col items-end gap-1">
                  <p className="text-[11px] text-[#888]">
                    {lead.lastActiveAt ? <RelativeTime at={lead.lastActiveAt} /> : lead.time}
                  </p>
                  <LeadStatusPill status={lead.status} compact />
                </div>
                {lead.unread > 0 ? (
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white text-[9px] text-black sm:h-5 sm:w-5 sm:text-[10px]">
                    {lead.unread}
                  </span>
                ) : null}
              </div>
            </button>
          ))}
        </div>
      </motion.section>

      {showAll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-[#252525] bg-[#111111] p-5">
            <div className="flex items-center justify-between">
              <p className="text-[14px] font-medium text-white">All Live Inbox Leads</p>
              <button type="button" onClick={() => setShowAll(false)} className="text-[12px] text-[#777] hover:text-white">
                Close
              </button>
            </div>
            <div className="mt-4 max-h-[55vh] space-y-2 overflow-y-auto pr-1">
              {leads.map((lead) => (
                <button
                  key={lead.id}
                  type="button"
                  onClick={() => {
                    setShowAll(false);
                    openConversation(lead.id);
                  }}
                  className="block w-full rounded-lg border border-[#1E1E1E] bg-[#0D0D0D] px-3 py-2 text-left text-[12px] text-[#D7D7D7] hover:border-[#333]"
                >
                  {lead.name} - {lead.source} - {lead.time}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {selectedLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-xl rounded-xl border border-[#252525] bg-[#111111] p-5">
            <div className="flex items-center justify-between">
              <p className="text-[15px] font-medium text-white">{selectedLead.name}</p>
              <button type="button" onClick={() => setSelectedLead(null)} className="text-[12px] text-[#777] hover:text-white">
                Close
              </button>
            </div>
            <div className="mt-4 space-y-2 text-[12px] text-[#BDBDBD]">
              <p className="rounded-lg border border-[#1E1E1E] bg-[#0D0D0D] px-3 py-2">Source: {selectedLead.source}</p>
              <p className="rounded-lg border border-[#1E1E1E] bg-[#0D0D0D] px-3 py-2">Phone: {selectedLead.phone ?? "Not available"}</p>
              <p className="rounded-lg border border-[#1E1E1E] bg-[#0D0D0D] px-3 py-2">Email: {selectedLead.email ?? "Not available"}</p>
              <p className="rounded-lg border border-[#1E1E1E] bg-[#0D0D0D] px-3 py-2">Latest message: {selectedLead.lastMessage}</p>
              <p className="rounded-lg border border-[#1E1E1E] bg-[#0D0D0D] px-3 py-2">Lead score: {selectedLead.score}</p>
              <p className="rounded-lg border border-[#1E1E1E] bg-[#0D0D0D] px-3 py-2">
                Status: <LeadStatusPill status={selectedLead.status} compact />
              </p>
            </div>
            <div className="mt-4">
              <Link
                href={
                  adminClientId
                    ? adminConversationsHref(adminClientId, { leadId: selectedLead.id })
                    : `/dashboard/conversations?leadId=${encodeURIComponent(selectedLead.id)}`
                }
                className="inline-flex rounded-md border border-[#6C5CE7] px-3 py-1.5 text-[12px] text-white hover:bg-[#6C5CE7]"
              >
                Open full conversation
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
