import Link from "next/link";
import { endOfMonth, format, parse } from "date-fns";
import { ADMIN_CLIENT_CREDITS_SELECT, createAdminDataClient } from "@/lib/admin/clients-query";
import {
  BILLING_HELP,
  BILLING_LABELS,
  clientPlanRevenueINR,
  revenuePerCreditINR,
} from "@/lib/admin/client-billing";
import { summarizeCreditLogs } from "@/lib/admin/credit-log-summary";
import CreditsMonthSelect from "@/components/admin/CreditsMonthSelect";
import AdminClientCostTable from "@/components/admin/AdminClientCostTable";
import { filterBillableLeads } from "@/lib/leads/broker-form-lead";
import { resolveLeadCreditLimit } from "@/lib/dashboard/credit-limit";
import { formatInr, type ClientCostRow } from "@/lib/admin/platform-overview";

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

function buildClientStats(
  clients: Array<{
    id: string;
    business_name: string;
    status: string | null;
    lead_credit_limit: number | null;
    plan_revenue_inr: number | null;
    whatsapp_phone_id: string | null;
    instagram_page_id: string | null;
  }>,
  logs: CreditLog[],
  leadsByClient: Map<string, number>,
): ClientCostRow[] {
  return clients.map((client) => {
    const clientLogs = logs.filter((l) => l.client_id === client.id);
    const usage = summarizeCreditLogs(clientLogs);
    const planPriceInr = clientPlanRevenueINR(client);
    const leadsMtd = leadsByClient.get(client.id) ?? 0;
    const leadCreditLimit = resolveLeadCreditLimit(client.lead_credit_limit);

    return {
      clientId: client.id,
      businessName: client.business_name,
      status: client.status ?? "active",
      plan: null,
      leadsToday: 0,
      leadsMtd,
      leadsTotal: 0,
      hotLeads: 0,
      messagesToday: 0,
      claudeCalls: usage.claudeCalls,
      tokens: usage.tokens,
      claudeCostInr: usage.claudeCostInr,
      waMessages: usage.waMessages,
      waCostInr: usage.waCostInr,
      smsMessages: usage.smsMessages,
      smsCostInr: usage.smsCostInr,
      totalCostInr: usage.totalCostInr,
      planPriceInr,
      marginInr: planPriceInr - usage.totalCostInr,
      costPerLeadInr: leadsMtd > 0 ? usage.totalCostInr / leadsMtd : 0,
      leadCreditUsed: leadsMtd,
      leadCreditLimit,
      leadCreditPct: leadCreditLimit > 0 ? Math.min(100, Math.round((leadsMtd / leadCreditLimit) * 100)) : 0,
      hasWhatsApp: !!client.whatsapp_phone_id,
      hasInstagram: !!client.instagram_page_id,
    };
  });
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

  const [
    { data: clientsRows },
    { data: logsMtdData, error: logsError },
    { data: logsAllData },
    { data: leadsMtdRows },
    { data: leadsAllRows },
  ] = await Promise.all([
    supabase.from("clients").select(ADMIN_CLIENT_CREDITS_SELECT).order("business_name", { ascending: true }),
    supabase
      .from("credit_logs")
      .select("id, client_id, log_type, channel, tokens_used, cost_inr, created_at")
      .gte("created_at", monthStart.toISOString())
      .lte("created_at", monthEnd.toISOString()),
    supabase
      .from("credit_logs")
      .select("id, client_id, log_type, channel, tokens_used, cost_inr, created_at"),
    supabase
      .from("leads")
      .select("client_id, primary_project_name, property_interest, primary_source, sources")
      .gte("created_at", monthStart.toISOString())
      .lte("created_at", monthEnd.toISOString()),
    supabase.from("leads").select("client_id, primary_project_name, property_interest, primary_source, sources"),
  ]);

  const clients = (clientsRows ?? []) as Array<{
    id: string;
    business_name: string;
    status: string | null;
    lead_credit_limit: number | null;
    plan_revenue_inr: number | null;
    whatsapp_phone_id: string | null;
    instagram_page_id: string | null;
  }>;

  const logsMtd = (logsMtdData ?? []) as CreditLog[];
  const logsAll = (logsAllData ?? []) as CreditLog[];

  const leadsMtdByClient = new Map<string, number>();
  for (const row of filterBillableLeads((leadsMtdRows ?? []) as Array<{ client_id: string | null }>)) {
    if (!row.client_id) continue;
    leadsMtdByClient.set(row.client_id, (leadsMtdByClient.get(row.client_id) ?? 0) + 1);
  }

  const leadsAllByClient = new Map<string, number>();
  for (const row of filterBillableLeads((leadsAllRows ?? []) as Array<{ client_id: string | null }>)) {
    if (!row.client_id) continue;
    leadsAllByClient.set(row.client_id, (leadsAllByClient.get(row.client_id) ?? 0) + 1);
  }

  const clientStats = buildClientStats(clients, logsMtd, leadsMtdByClient);
  clientStats.sort((a, b) => b.totalCostInr - a.totalCostInr);

  const allTimeUsage = summarizeCreditLogs(logsAll);
  const allTimeLeads = Array.from(leadsAllByClient.values()).reduce((a, b) => a + b, 0);
  const contractRevenue = clients.reduce((sum, c) => sum + clientPlanRevenueINR(c), 0);
  const allTimeMargin = contractRevenue - allTimeUsage.totalCostInr;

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
  const allTimeCostPerLead = allTimeLeads > 0 ? allTimeUsage.totalCostInr / allTimeLeads : 0;

  const primary = clients[0];
  const creditsSold = primary ? resolveLeadCreditLimit(primary.lead_credit_limit) : 200;
  const perCredit = primary ? revenuePerCreditINR(primary) : 100;

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-violet-400/90">Billing</p>
          <h1 className="mt-2 text-[26px] font-semibold tracking-tight text-white">Costs &amp; Credits</h1>
          <p className="mt-1 text-[13px] text-[#737373]">
            {monthLabel(monthStart)} ({BILLING_LABELS.mtd}) · Claude API, WhatsApp &amp; SMS
          </p>
        </div>
        <CreditsMonthSelect value={selected} options={monthOptions} dark />
      </div>

      <section className="rounded-xl border border-[#252525] bg-[#0c0c0c] p-5 text-[13px] text-[#a3a3a3]">
        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-violet-300/90">How to read this page</div>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          {(
            [
              [BILLING_LABELS.mtd, BILLING_HELP.mtd],
              [BILLING_LABELS.platformCost, BILLING_HELP.platformCost],
              [BILLING_LABELS.clientRevenue, BILLING_HELP.clientRevenue],
              [BILLING_LABELS.margin, BILLING_HELP.margin],
              [BILLING_LABELS.costPerLead, BILLING_HELP.costPerLead],
              ["All-time totals", BILLING_HELP.allTime],
            ] as const
          ).map(([term, help]) => (
            <div key={term}>
              <dt className="font-medium text-white">{term}</dt>
              <dd className="mt-0.5 text-[12px] leading-relaxed">{help}</dd>
            </div>
          ))}
        </dl>
        {primary ? (
          <p className="mt-4 border-t border-[#222] pt-4 text-[12px] text-[#737373]">
            <span className="text-white">{primary.business_name}</span> contract:{" "}
            <span className="text-emerald-300">{formatInr(clientPlanRevenueINR(primary), 0)}</span> for{" "}
            {creditsSold} lead credits ({formatInr(perCredit, 0)}/credit).
          </p>
        ) : null}
      </section>

      {logsError ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-[13px] text-amber-200">
          `credit_logs` is not available yet: {logsError.message}
        </div>
      ) : null}

      <div>
        <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#555]">
          This month ({BILLING_LABELS.mtd})
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              label: BILLING_LABELS.clientRevenue,
              value: formatInr(totals.revenue, 0),
              sub: `${creditsSold} lead credits sold`,
            },
            {
              label: `${BILLING_LABELS.platformCost} (MTD)`,
              value: formatInr(totals.costs, 0),
              sub: `Claude ${formatInr(totals.claude, 0)} · ${totals.tokens.toLocaleString("en-IN")} tokens`,
            },
            {
              label: `${BILLING_LABELS.margin} (MTD)`,
              value: formatInr(margin, 0),
              sub: `${marginPct.toFixed(1)}% of client revenue`,
              accent: margin >= 0,
            },
            {
              label: `${BILLING_LABELS.costPerLead} (MTD)`,
              value: totals.leads > 0 ? formatInr(costPerLead) : "—",
              sub: `${totals.leads} leads this month`,
            },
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
      </div>

      <div>
        <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#555]">All-time (since go-live)</div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              label: "Total platform cost",
              value: formatInr(allTimeUsage.totalCostInr, 0),
              sub: `${allTimeUsage.claudeCalls} Claude calls · ${allTimeUsage.tokens.toLocaleString("en-IN")} tokens`,
            },
            {
              label: "Total leads captured",
              value: String(allTimeLeads),
              sub: `${allTimeUsage.waMessages} WA · ${allTimeUsage.smsMessages} SMS log rows`,
            },
            {
              label: "All-time cost / lead",
              value: allTimeLeads > 0 ? formatInr(allTimeCostPerLead) : "—",
              sub: "Lifetime platform spend ÷ leads",
            },
            {
              label: "Contract margin (est.)",
              value: formatInr(allTimeMargin, 0),
              sub: `${formatInr(contractRevenue, 0)} revenue − ${formatInr(allTimeUsage.totalCostInr, 0)} cost`,
              accent: allTimeMargin >= 0,
            },
          ].map((card) => (
            <div
              key={card.label}
              className="rounded-xl border border-[#1A1A1A] bg-[#0D0D0D] p-5"
            >
              <div className="text-[10px] uppercase tracking-[0.12em] text-[#6b6b6b]">{card.label}</div>
              <div
                className="mt-2 text-[24px] font-light text-white"
                style={{ color: card.accent === false ? "#f87171" : card.accent === true ? "#34d399" : undefined }}
              >
                {card.value}
              </div>
              <div className="mt-2 text-[11px] text-[#737373]">{card.sub}</div>
            </div>
          ))}
        </div>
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
                <div className="mt-1 text-[12px] text-[#737373]">
                  {row.leadCreditLimit} credits · sold at {formatInr(row.planPriceInr, 0)}
                </div>
              </div>
              <div className={`text-[13px] font-medium ${row.marginInr >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                MTD margin {formatInr(row.marginInr)}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 text-[13px] md:grid-cols-4">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#555]">Claude (MTD)</div>
                <div className="mt-1 text-white">{row.claudeCalls} calls</div>
                <div className="text-[#737373]">{row.tokens.toLocaleString("en-IN")} tokens · {formatInr(row.claudeCostInr)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#555]">Messaging (MTD)</div>
                <div className="mt-1 text-white">WA {row.waMessages} · SMS {row.smsMessages}</div>
                <div className="text-[#737373]">{formatInr(row.waCostInr + row.smsCostInr)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#555]">Leads (MTD)</div>
                <div className="mt-1 text-white">
                  {row.leadsMtd} / {row.leadCreditLimit} credits
                </div>
                <div className="text-sky-300">{row.leadsMtd > 0 ? `${formatInr(row.costPerLeadInr)} platform / lead` : "—"}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#555]">Platform cost (MTD)</div>
                <div className="mt-1 text-white">{formatInr(row.totalCostInr)}</div>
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
