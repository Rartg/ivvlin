"use client";

import type { FormEvent } from "react";
import { useMemo, useState } from "react";
import type { UserRole } from "@/lib/types";
import { Button } from "@/components/ui/button";

type Props = {
  redirectPath?: string;
  skipProfileCheck?: boolean;
};

type LoginResponse = {
  ok?: boolean;
  error?: string;
  role?: UserRole | null;
  redirectTo?: string;
};

export default function LoginForm({ redirectPath, skipProfileCheck = false }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const canSubmit = useMemo(() => email.trim().length > 0 && password.length > 0, [email, password]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!canSubmit) return;
    setIsLoading(true);

    try {
      const loginRes = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
        }),
      });
      const loginJson = (await loginRes.json().catch(() => ({}))) as LoginResponse;
      if (!loginRes.ok || !loginJson?.ok) {
        const msg = (loginJson?.error ?? "").toLowerCase();
        if (msg.includes("email not confirmed")) {
          setError("Confirm your email in Supabase Auth, or disable email confirmation for this project.");
          return;
        }
        setError(loginJson?.error || "Invalid email or password.");
        return;
      }

      const apiTarget = loginJson.redirectTo ?? "/dashboard";
      const destination =
        redirectPath && redirectPath.startsWith("/") ? redirectPath : apiTarget;

      if (!skipProfileCheck && loginJson.role !== "admin" && loginJson.role !== "client") {
        setError(
          "Your account has no client/admin profile in this database. Run: npm run seed:18avenue (or add a profiles row for your user).",
        );
        return;
      }

      window.location.assign(destination);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Invalid credentials";
      setError(message || "Invalid credentials");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="bg-[#111827] border border-[#1f2937] rounded-xl p-6">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <label className="text-xs font-semibold uppercase tracking-widest text-[#9ca3af]">Email</label>
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            type="email"
            autoComplete="email"
            className="w-full rounded-lg bg-[#030712] border border-[#1f2937] px-3 py-2 outline-none focus:border-[#f9fafb]/40 text-[#f9fafb]"
            placeholder="you@company.com"
          />
        </div>

        <div className="flex flex-col gap-2">
          <label className="text-xs font-semibold uppercase tracking-widest text-[#9ca3af]">Password</label>
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type="password"
            autoComplete="current-password"
            className="w-full rounded-lg bg-[#030712] border border-[#1f2937] px-3 py-2 outline-none focus:border-[#f9fafb]/40 text-[#f9fafb]"
            placeholder="••••••••"
          />
        </div>

        {error ? <p className="text-sm text-red-300">{error}</p> : null}

        <Button
          type="submit"
          disabled={!canSubmit || isLoading}
          className="h-11 rounded-lg bg-white text-black hover:bg-[#f3f4f6]"
        >
          {isLoading ? "Signing in..." : "Sign in"}
        </Button>
      </form>
    </div>
  );
}
