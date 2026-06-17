import Link from "next/link";
import { createAdminDataClient } from "@/lib/admin/clients-query";
import { fetchPlatformOverview, formatInr } from "@/lib/admin/platform-overview";

export const dynamic = "force-dynamic";

export default async function AdminClientsPage() {
  const supabase = await createAdminDataClient();
  if (!supabase) {
    return <div className="p-8 text-[#737373]">Configure Supabase env vars to load clients.</div>;
  }

  const [{ data: clientsRows }, overview] = await Promise.all([
    supabase
      .from("clients")
      .select("id, business_name, email, status, created_at, plan")
      .order("created_at", { ascending: false }),
    fetchPlatformOverview(supabase),
  ]);

  const costById = new Map(overview.clients.map((c) => [c.clientId, c]));

  const clients = (clientsRows ?? []) as Array<{
    id: string;
    business_name: string;
    email: string;
    status: string | null;
    plan: string | null;
  }>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-violet-400/90">Tenants</p>
          <h1 className="mt-2 text-[26px] font-semibold tracking-tight text-white">Clients</h1>
          <p className="mt-1 text-[13px] text-[#737373]">{clients.length} accounts on IVVLIN</p>
        </div>
        <Link
          href="/admin/clients/new"
          className="inline-flex h-10 items-center rounded-lg bg-white px-4 text-[13px] font-medium text-black transition-colors hover:bg-[#f3f4f6]"
        >
          Add Client
        </Link>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#1A1A1A] bg-[#0D0D0D]">
        {clients.length === 0 ? (
          <div className="p-8 text-center text-[13px] text-[#737373]">No clients found.</div>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-[#1A1A1A] text-left text-[10px] uppercase tracking-[0.12em] text-[#555]">
                <th className="px-5 py-3">Business</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Cost MTD</th>
                <th className="px-4 py-3">₹ / lead</th>
                <th className="px-5 py-3 text-right">Open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A1A1A]">
              {clients.map((c) => {
                const cost = costById.get(c.id);
                return (
                  <tr key={c.id} className="transition-colors hover:bg-white/[0.02]">
                    <td className="px-5 py-3 font-medium text-white">{c.business_name}</td>
                    <td className="px-4 py-3 text-[#9ca3af]">{c.email || "—"}</td>
                    <td className="px-4 py-3 capitalize text-[#737373]">{c.status ?? "active"}</td>
                    <td className="px-4 py-3 text-pink-300">{cost ? formatInr(cost.totalCostInr, 0) : "—"}</td>
                    <td className="px-4 py-3 text-sky-300">
                      {cost && cost.leadsMtd > 0 ? formatInr(cost.costPerLeadInr) : "—"}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Link
                        href={`/admin/tenant/${encodeURIComponent(c.id)}`}
                        className="font-medium text-violet-300 hover:text-violet-200"
                      >
                        Dashboard →
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
