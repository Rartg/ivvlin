"use client";

import type { ReactNode } from "react";
import type { Client, UserRole } from "@/lib/types";
import AdminSidebar from "@/components/admin/AdminSidebar";
import MobileAdminNav from "@/components/layout/MobileAdminNav";

type Props = {
  clients: Client[];
  userName: string;
  userRole: UserRole;
  children: ReactNode;
};

export default function AdminLayoutShell({ clients, userName, userRole, children }: Props) {
  return (
    <div className="min-h-screen bg-black text-white">
      <div className="hidden md:block">
        <AdminSidebar clients={clients} userName={userName} userRole={userRole} />
      </div>

      <MobileAdminNav clients={clients} userName={userName} userRole={userRole} />

      <div className="flex min-h-screen min-w-0 flex-col lg:pl-[220px]">
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 sm:px-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
