import Link from "next/link";
import LoginForm from "../LoginForm";

export default async function LoginSspPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = searchParams ? await searchParams : undefined;
  const redirect = resolved?.redirect;
  const redirectPath = typeof redirect === "string" ? redirect : undefined;

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#05070d] text-zinc-100 px-6">
      <div className="w-full max-w-md site-fade-up">
        <div className="flex flex-col items-center gap-4 mb-8 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-violet-400/90">Client portal</p>
          <h1 className="text-[26px] font-semibold tracking-tight text-white">Sarthak Singapore Group</h1>
          <p className="text-[13px] text-zinc-400 leading-relaxed max-w-sm">
            Sign in to view SSP dashboard, conversations, and site visits.
          </p>
        </div>
        <LoginForm redirectPath={redirectPath ?? "/dashboard/conversations"} />
        <div className="mt-6 flex flex-col gap-2 text-center text-[12px] text-zinc-500">
          <Link href="/login" className="hover:text-zinc-300 transition-colors">
            Other IVVLIN login →
          </Link>
          <Link href="/" className="hover:text-zinc-300 transition-colors">
            ← Back to home
          </Link>
        </div>
      </div>
    </main>
  );
}
