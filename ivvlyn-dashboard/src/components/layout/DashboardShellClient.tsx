"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import Sidebar from "@/components/layout/Sidebar";
import Topbar from "@/components/layout/Topbar";

type Props = {
  clientName: string;
  children: React.ReactNode;
};

export default function DashboardShellClient({ clientName, children }: Props) {
  const pathname = usePathname();
  const isInboxPage = pathname?.startsWith("/dashboard/conversations");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  if (isInboxPage) {
    return (
      <div className="min-h-screen bg-black text-white">
        <Sidebar
          clientName={clientName}
          planName="Premium Plan"
          creditsUsed={247}
          creditsLimit={500}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />
        <div className="flex min-h-screen min-w-0 flex-col lg:pl-[220px]">
          <Topbar clientName={clientName} onToggleSidebar={() => setMobileNavOpen((v) => !v)} />
          <div className="min-h-0 min-w-0 flex-1">{children}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <Sidebar
        clientName={clientName}
        planName="Premium Plan"
        creditsUsed={247}
        creditsLimit={500}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />
      <div className="flex min-h-screen min-w-0 flex-col lg:pl-[220px]">
        <Topbar clientName={clientName} onToggleSidebar={() => setMobileNavOpen((v) => !v)} />
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 sm:px-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
