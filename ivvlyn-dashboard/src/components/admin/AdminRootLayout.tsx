"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { Client, UserRole } from "@/lib/types";
import AdminLayoutShell from "@/components/admin/AdminLayoutShell";

type Props = {
  clients: Client[];
  userName: string;
  userRole: UserRole;
  children: ReactNode;
};

export default function AdminRootLayout({ clients, userName, userRole, children }: Props) {
  const pathname = usePathname() ?? "";

  if (pathname.startsWith("/admin/tenant/")) {
    return <>{children}</>;
  }

  return (
    <AdminLayoutShell clients={clients} userName={userName} userRole={userRole}>
      {children}
    </AdminLayoutShell>
  );
}
