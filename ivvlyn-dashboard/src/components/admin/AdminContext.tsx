"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

type AdminContextValue = {
  activeClientId: string | null;
  setActiveClientId: (clientId: string | null) => void;
};

const AdminContext = createContext<AdminContextValue | null>(null);

export function AdminContextProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const clientIdFromPath = useMemo(() => {
    const m = pathname.match(/^\/admin\/tenant\/([^/?#]+)/);
    return m?.[1] ? decodeURIComponent(m[1]) : null;
  }, [pathname]);

  const clientIdFromQuery = useMemo(() => {
    const v = searchParams.get("clientId");
    return typeof v === "string" && v.length ? v : null;
  }, [searchParams]);

  const [activeClientId, setActiveClientIdState] = useState<string | null>(
    clientIdFromPath ?? clientIdFromQuery,
  );

  useEffect(() => {
    setActiveClientIdState(clientIdFromPath ?? clientIdFromQuery);
  }, [clientIdFromPath, clientIdFromQuery]);

  function setActiveClientId(clientId: string | null) {
    setActiveClientIdState(clientId);

    if (clientId) {
      router.push(`/admin/tenant/${encodeURIComponent(clientId)}`);
      return;
    }

    router.push("/admin");
  }

  const value = useMemo<AdminContextValue>(
    () => ({ activeClientId, setActiveClientId }),
    [activeClientId, setActiveClientId]
  );

  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function useAdminContext() {
  const v = useContext(AdminContext);
  if (!v) throw new Error("useAdminContext must be used within AdminContextProvider");
  return v;
}

