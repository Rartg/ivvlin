import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { UserRole } from "@/lib/types";

export type AuthUserWithProfile = {
  userId: string;
  email: string | null;
  role: UserRole | null;
  clientId: string | null;
  fullName: string | null;
};

/** Deduped per request — layout + pages share one session/profile round-trip. */
export const getUserWithProfile = cache(async (): Promise<AuthUserWithProfile | null> => {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data: sessionData } = await supabase.auth.getSession();
  const sessionUser = sessionData.session?.user;
  if (!sessionUser) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, client_id, full_name")
    .eq("id", sessionUser.id)
    .maybeSingle();

  const typed = (profile as { role?: UserRole | null; client_id?: string | null; full_name?: string | null } | null) ?? null;

  return {
    userId: sessionUser.id,
    email: sessionUser.email ?? null,
    role: typed?.role ?? null,
    clientId: typed?.client_id ?? null,
    fullName: typed?.full_name ?? null,
  };
});
