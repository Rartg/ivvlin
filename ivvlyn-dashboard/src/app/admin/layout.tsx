import type { ReactNode } from "react";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { createAdminDataClient, fetchAdminClients } from "@/lib/admin/clients-query";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AdminContextProvider } from "@/components/admin/AdminContext";
import AdminRootLayout from "@/components/admin/AdminRootLayout";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireAdmin();
  const supabase = (await createAdminDataClient()) ?? (await createSupabaseServerClient());

  let clients: Array<import("@/lib/types").Client> = [];
  let userName = "Admin";
  let userRole: import("@/lib/types").UserRole = "admin";

  if (supabase) {
    const { data: sessionData } = await supabase.auth.getSession();
    const session = sessionData.session;

    if (session) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("role, full_name")
        .eq("id", session.user.id)
        .maybeSingle();

      userRole = ((profile as unknown as { role?: import("@/lib/types").UserRole | null } | null | undefined)?.role ??
        "client") as import("@/lib/types").UserRole;
      userName =
        (profile as unknown as { full_name?: string | null } | null | undefined)?.full_name ??
        userName;
    }

    clients = await fetchAdminClients(supabase);
  }

  return (
    <Suspense fallback={null}>
      <AdminContextProvider>
        <AdminRootLayout clients={clients} userName={userName} userRole={userRole}>
          {children}
        </AdminRootLayout>
      </AdminContextProvider>
    </Suspense>
  );
}
