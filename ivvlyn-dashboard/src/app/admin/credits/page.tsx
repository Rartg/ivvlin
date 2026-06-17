import Link from "next/link";
import { endOfMonth, format, parse } from "date-fns";
import { createAdminDataClient } from "@/lib/admin/clients-query";
import CreditsMonthSelect from "@/components/admin/CreditsMonthSelect";
import AdminClientCostTable from "@/components/admin/AdminClientCostTable";
import {
  CLAUDE_COST_PER_TOKEN_INR,
  SMS_COST_PER_MESSAGE_INR,
  WA_COST_PER_MESSAGE_INR,
  formatInr,
  planPriceINR,
  type ClientCostRow,
} from "@/lib/admin/platform-overview";

type Search = {
  month?: string;
};

type CreditLog = {
  id: string;
  client_id: string | null;
  log_type: string | null;
  channel: string | null;
  tokens_used: number | null;
  cost_inr: number | null;
  created_at: string;
};

function monthKey(d: Date) {
  return format(d, "yyyy-MM");
}

function monthLabel(d: Date) {
  return format(d, "MMMM yyyy");
}

export default async function AdminCreditsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const resolved = await searchParams;
  const now = new Date();
  const selected = resolved.month && /^\d{4}-\d{2}$/.test(resolved.month) ? resolved.month : monthKey(now);
  const selectedDate = parse(`${selected}-01`, "yyyy-MM-dd", new Date());
  const monthStart = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
  const monthEnd = endOfMonth(monthStart);

  const monthOptions = Array.from({ length: 6 }).map((_, idx) => {
    const d = new Date(now.getFullYear(), now.getMonth() - idx, 1);
    return monthKey(d);
  });

  const supabase = await createAdminDataClient();
  if (!supabase) {
    return (
      <div className="p-8 text-[#737373]">
        Configure Supabase env vars to load credit usage.
      </div>
    );
  }

  const [{ data: clientsRows }, { data: logsData, error: logsError }, { data: leadsMtdRows }] = await Promise.all([
    supabase
      .from("clients")
      .select("id, business_name, status, plan, lead_credit_limit, whatsapp_phone_id, instagram_page_id")
      .order("business_name", { ascending: true }),
    supabase
      .from("credit_logs")
      .select("id, client_id, log_type, channel, tokens_used, cost_inr, created_at")
      .gte("created_at", monthStart.toISOString())
      .lte("created_at", monthEnd.toISOString()),
    supabase
      .from("leads")
      .select("client_id")
      .gte("created_at", monthStart.toISOString())
      .lte("created_at", monthEnd.toISOString()),
  ]);

  const clients = (clientsRows ?? []) as Array<{
    id: string;
    business_name: string;
    status: string | null;
    plan: string | null;
    lead_credit_limit: number | null;
    whatsapp_phone_id: string | null;
    instagram_page_id: string | null;
  }>;

  const logs = (logsData ?? []) as CreditLog[];
  const leadsMtdByClient = new Map<string, number>();
  for (const row of (leadsMtdRows ?? []) as Array<{ client_id: string | null }>) {
    if (!row.client_id) continue;
    leadsMtdByClient.set(row.client_id, (leadsMtdByClient.get(row.client_id) ?? 0) + 1);
  }

  const clientStats: ClientCostRow[] = clients.map((client) => {
    const clientLogs = logs.filter((l) => l.client_id === client.id);
    let claudeCalls = 0;
    let tokens = 0;
    let claudeCostInr = 0;
    let waMessages = 0;
    let smsMessages = 0;

    for (const log of clientLogs) {
      if ((log.log_type ?? "").toLowerCase().includes("claude")) {
        claudeCalls += 1;
        const t = Number(log.tokens_used ?? 0);
        tokens += t;
        const stored = Number(log.cost_inr ?? 0);
        claudeCostInr += stored > 0 ? stored : t * CLAUDE_COST_PER_TOKEN_INR;
      }
      if (log.channel === "whatsapp") waMessages += 1;
      if (log.channel === "sms") smsMessages += 1;
    }

    const waCostInr = waMessages * WA_COST_PER_MESSAGE_INR;
    const smsCostInr = smsMessages * SMS_COST_PER_MESSAGE_INR;
    const totalCostInr = claudeCostInr + waCostInr + smsCostInr;
    const planPriceInr = planPriceINR(client.plan);
    const leadsMtd = leadsMtdByClient.get(client.id) ?? 0;
    const leadCreditLimit = client.lead_credit_limit ?? 200;

    return {
      clientId: client.id,
      businessName: client.business_name,
      status: client.status ?? "active",
      plan: client.plan,
      leadsToday: 0,
      leadsMtd,
      leadsTotal: 0,
      hotLeads: 0,
      messagesToday: 0,
      claudeCalls,
      tokens,
      claudeCostInr,
      waMessages,
      waCostInr,
      smsMessages,
      smsCostInr,
      totalCostInr,
      planPriceInr,
      marginInr: planPriceInr - totalCostInr,
      costPerLeadInr: leadsMtd > 0 ? totalCostInr / leadsMtd : 0,
      leadCreditUsed: leadsMtd,
      leadCreditLimit,
      leadCreditPct: leadCreditLimit > 0 ? Math.min(100, Math.round((leadsMtd / leadCreditLimit) * 100)) : 0,
      hasWhatsApp: !!client.whatsapp_phone_id,
      hasInstagram: !!client.instagram_page_id,
    };
  });

  clientStats.sort((a, b) => b.totalCostInr - a.totalCostInr);

  const totals = clientStats.reduce(
    (acc, item) => {
      acc.revenue += item.planPriceInr;
      acc.costs += item.totalCostInr;
      acc.claude += item.claudeCostInr;
      acc.tokens += item.tokens;
      acc.calls += item.claudeCalls;
      acc.leads += item.leadsMtd;
      return acc;
    },
    { revenue: 0, costs: 0, claude: 0, tokens: 0, calls: 0, leads: 0 },
  );
  const margin = totals.revenue - totals.costs;
  const marginPct = totals.revenue > 0 ? (margin / totals.revenue) * 100 : 0;
  const costPerLead = totals.leads > 0 ? totals.costs / totals.leads : 0;

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-violet-400/90">Billing</p>
          <h1 className="mt-2 text-[26px] font-semibold tracking-tight text-white">Costs & Credits</h1>
          <p className="mt-1 text-[13px] text-[#737373]">{monthLabel(monthStart)} · Claude API, WhatsApp & SMS</p>
        </div>
        <CreditsMonthSelect value={selected} options={monthOptions} dark />
      </div>

      {logsError ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-[13px] text-amber-200">
          `credit_logs` is not available yet: {logsError.message}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Total revenue", value: formatInr(totals.revenue, 0), sub: "Plan MRR rollup" },
          { label: "Total costs", value: formatInr(totals.costs, 0), sub: `Claude ${formatInr(totals.claude, 0)}` },
          { label: "Estimated margin", value: formatInr(margin, 0), sub: `${marginPct.toFixed(1)}% margin`, accent: margin >= 0 },
          { label: "Cost per lead", value: totals.leads > 0 ? formatInr(costPerLead) : "—", sub: `${totals.leads} leads MTD` },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-[#252525] bg-gradient-to-b from-[#111] to-[#0c0c0c] p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]"
          >
            <div className="text-[10px] uppercase tracking-[0.12em] text-[#6b6b6b]">{card.label}</div>
            <div
              className="mt-2 text-[28px] font-light text-white"
              style={{ color: card.accent === false ? "#f87171" : card.accent === true ? "#34d399" : undefined }}
            >
              {card.value}
            </div>
            <div className="mt-2 text-[11px] text-[#9a9a9a]">{card.sub}</div>
          </div>
        ))}
      </div>

      <AdminClientCostTable clients={clientStats} monthLabel={monthLabel(monthStart)} />

      <div className="space-y-4">
        {clientStats.map((row) => (
          <section
            key={row.clientId}
            className="rounded-xl border border-[#1A1A1A] bg-[#0D0D0D] p-5 transition-colors hover:border-[#333]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <Link
                  href={`/admin/tenant/${encodeURIComponent(row.clientId)}`}
                  className="text-[16px] font-medium text-white hover:text-violet-200"
                >
                  {row.businessName}
                </Link>
                <div className="mt-1 text-[12px] capitalize text-[#737373]">{row.status}</div>
              </div>
              <div className={`text-[13px] font-medium ${row.marginInr >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                Margin {formatInr(row.marginInr)}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 text-[13px] md:grid-cols-4">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#555]">Claude</div>
                <div className="mt-1 text-white">{row.claudeCalls} calls</div>
                <div className="text-[#737373]">{row.tokens.toLocaleString("en-IN")} tokens · {formatInr(row.claudeCostInr)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#555]">Messaging</div>
                <div className="mt-1 text-white">WA {row.waMessages} · SMS {row.smsMessages}</div>
                <div className="text-[#737373]">{formatInr(row.waCostInr + row.smsCostInr)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#555]">Leads MTD</div>
                <div className="mt-1 text-white">{row.leadsMtd}</div>
                <div className="text-sky-300">{row.leadsMtd > 0 ? `${formatInr(row.costPerLeadInr)} / lead` : "—"}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#555]">Plan</div>
                <div className="mt-1 text-white">{formatInr(row.planPriceInr, 0)}/mo</div>
              </div>
            </div>

            <div className="mt-4">
              <Link
                href={`/admin/credits/logs?month=${selected}&clientId=${encodeURIComponent(row.clientId)}`}
                className="text-[13px] font-medium text-violet-300 hover:text-violet-200"
              >
                View detailed logs →
              </Link>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
