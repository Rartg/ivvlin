import { redirect } from "next/navigation";
import { getUserWithProfile, type AuthUserWithProfile } from "@/lib/auth/getUser";

export type ClientAuth = AuthUserWithProfile & { clientId: string };

/** Cached auth for dashboard pages — avoids duplicate getSession + profiles per route. */
export async function requireClientAuth(): Promise<ClientAuth> {
  const auth = await getUserWithProfile();
  if (!auth?.clientId || auth.role !== "client") redirect("/login");
  return { ...auth, clientId: auth.clientId };
}
