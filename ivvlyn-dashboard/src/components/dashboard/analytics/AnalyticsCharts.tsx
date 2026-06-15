"use client";

import { useMemo } from "react";
import type { ReactNode } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
} from "recharts";

type LeadVolumePoint = { date: string; count: number };
type SourcePoint = { source: string; count: number };
type ScoreBinPoint = { bin: string; count: number };
type ChannelPerfPoint = { date: string; whatsapp: number; instagram: number; facebook: number };

type Props = {
  leadVolume: LeadVolumePoint[];
  sources: SourcePoint[];
  scoreBins: ScoreBinPoint[];
  channelPerformance: ChannelPerfPoint[];
};

const card =
  "min-w-0 rounded-2xl border border-white/[0.07] bg-gradient-to-b from-[#141414] via-[#101010] to-[#0a0a0a] p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.045)] sm:p-5";

const insightBox =
  "mt-4 rounded-xl border border-white/[0.06] bg-white/[0.03] px-4 py-3 text-[12px] leading-relaxed text-[#9ca3af]";

const axisTick = { fill: "rgba(163,163,163,0.85)", fontSize: 11 };
const gridStroke = "rgba(255,255,255,0.06)";

function ChartInsight({ children }: { children: ReactNode }) {
  return <div className={insightBox}>{children}</div>;
}

function maxCount(rows: { count: number }[]): number {
  return rows.reduce((m, r) => Math.max(m, r.count), 0);
}

/** Y-axis ceiling with headroom — works for 1 lead or hundreds in a bin. */
function countAxisMax(max: number): number {
  if (max <= 0) return 5;
  if (max <= 5) return max + 2;
  if (max <= 25) return Math.ceil(max * 1.2);
  if (max <= 100) return Math.ceil(max / 5) * 5 + 5;
  return Math.ceil(max / 50) * 50 + 10;
}

function countAxisWidth(yMax: number): number {
  const digits = String(yMax).length;
  return Math.min(56, 28 + digits * 7);
}

type TipPayload = { name?: string; value?: number; color?: string; dataKey?: string | number };

function ChartTooltip({
  active,
  label,
  payload,
}: {
  active?: boolean;
  label?: string;
  payload?: TipPayload[];
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-white/[0.1] bg-[#121212]/95 px-3.5 py-2.5 shadow-2xl backdrop-blur-md">
      <p className="mb-1.5 text-[11px] font-medium tracking-wide text-neutral-500">{label}</p>
      <ul className="space-y-1">
        {payload.map((p) => (
          <li key={String(p.dataKey ?? p.name)} className="flex items-center gap-2 text-[12px] tabular-nums text-neutral-100">
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: p.color ?? "#a3a3a3" }}
              aria-hidden
            />
            <span className="text-neutral-400">{p.name}</span>
            <span className="ml-auto font-medium text-white">{p.value ?? 0}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function AnalyticsCharts({
  leadVolume,
  sources,
  scoreBins,
  channelPerformance,
}: Props) {
  const scorePeak = useMemo(() => maxCount(scoreBins), [scoreBins]);
  const scoreTotal = useMemo(() => scoreBins.reduce((s, b) => s + b.count, 0), [scoreBins]);
  const scoreYMax = useMemo(() => countAxisMax(scorePeak), [scorePeak]);

  const sourcePeak = useMemo(() => maxCount(sources), [sources]);
  const sourceYMax = useMemo(() => countAxisMax(sourcePeak), [sourcePeak]);

  const channelPeak = useMemo(() => {
    let m = 0;
    for (const row of channelPerformance) {
      m = Math.max(m, row.whatsapp + row.instagram + row.facebook);
    }
    return m;
  }, [channelPerformance]);
  const channelYMax = useMemo(() => countAxisMax(channelPeak), [channelPeak]);

  return (
    <div className="space-y-4 sm:space-y-6">
      <section className={card}>
        <div className="text-[13px] font-medium tracking-tight text-neutral-100">Lead volume</div>
        <div className="mt-0.5 text-[12px] text-neutral-500">New leads + inbound messages per day · last 7 days</div>
        <div className="mt-4 h-[220px] min-w-0 sm:mt-5 sm:h-[268px]">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={leadVolume} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
              <defs>
                <linearGradient id="volFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#9d8bfa" stopOpacity={0.35} />
                  <stop offset="55%" stopColor="#6b5dd4" stopOpacity={0.08} />
                  <stop offset="100%" stopColor="#4c3d9e" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="volStroke" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#b8a9fc" />
                  <stop offset="100%" stopColor="#7c6ae8" />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={gridStroke} vertical={false} strokeDasharray="3 6" />
              <XAxis dataKey="date" axisLine={false} tickLine={false} tick={axisTick} dy={6} />
              <YAxis axisLine={false} tickLine={false} tick={axisTick} width={36} />
              <Tooltip content={<ChartTooltip />} cursor={{ stroke: "rgba(167,139,250,0.25)", strokeWidth: 1 }} />
              <Area
                type="monotone"
                dataKey="count"
                name="Activity"
                stroke="url(#volStroke)"
                strokeWidth={2.25}
                fill="url(#volFill)"
                dot={{ r: 0 }}
                activeDot={{ r: 4, fill: "#c4b5fd", stroke: "#1a1528", strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className={card}>
        <div className="text-[13px] font-medium tracking-tight text-neutral-100">Lead sources</div>
        <div className="mt-0.5 text-[12px] text-neutral-500">Magicbricks, Meta, Website, Facebook &amp; more · last 30 days</div>
        <div className="mt-4 h-[220px] min-w-0 sm:mt-5 sm:h-[248px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={sources} barCategoryGap="18%" margin={{ top: 8, right: 8, left: -8, bottom: 4 }}>
              <defs>
                <linearGradient id="srcBar" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#a89fd4" stopOpacity={0.95} />
                  <stop offset="100%" stopColor="#5c5378" stopOpacity={0.55} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={gridStroke} vertical={false} strokeDasharray="3 6" />
              <XAxis
                dataKey="source"
                tick={axisTick}
                interval={0}
                angle={-22}
                textAnchor="end"
                height={62}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                domain={[0, sourceYMax]}
                axisLine={false}
                tickLine={false}
                tick={axisTick}
                width={countAxisWidth(sourceYMax)}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(255,255,255,0.03)" }} />
              <Bar dataKey="count" name="Leads" fill="url(#srcBar)" radius={[6, 6, 0, 0]} maxBarSize={48} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className={card}>
        <div className="text-[13px] font-medium tracking-tight text-neutral-100">Score distribution</div>
        <div className="mt-0.5 text-[12px] text-neutral-500">
          How many leads sit in each Vaani intent score band (0–100)
          {scoreTotal > 0 ? (
            <span className="text-neutral-400">
              {" "}
              · {scoreTotal} lead{scoreTotal === 1 ? "" : "s"} · peak bucket {scorePeak}
            </span>
          ) : null}
        </div>
        <ChartInsight>
          <strong className="font-medium text-neutral-200">What this shows:</strong> Each bar is the number of leads in
          that score range. Vaani and your pipeline rules assign a score from 0 (cold/new) to 100 (very hot). For example,
          one lead in <span className="text-neutral-300">20–40</span> and one in{" "}
          <span className="text-neutral-300">80–100</span> means you have a cooler enquiry and a high-intent buyer in the
          workspace — not WhatsApp message volume.
        </ChartInsight>
        <div className="mt-4 h-[220px] min-w-0 sm:mt-5 sm:h-[248px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={scoreBins} barCategoryGap="22%" margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
              <defs>
                <linearGradient id="scoreBar" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#8ab8e8" stopOpacity={0.9} />
                  <stop offset="100%" stopColor="#4a6a8f" stopOpacity={0.45} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={gridStroke} vertical={false} strokeDasharray="3 6" />
              <XAxis dataKey="bin" axisLine={false} tickLine={false} tick={axisTick} dy={6} />
              <YAxis
                allowDecimals={false}
                domain={[0, scoreYMax]}
                axisLine={false}
                tickLine={false}
                tick={axisTick}
                width={countAxisWidth(scoreYMax)}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(255,255,255,0.03)" }} />
              <Bar dataKey="count" name="Leads" fill="url(#scoreBar)" radius={[6, 6, 0, 0]} maxBarSize={56} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className={card}>
        <div className="text-[13px] font-medium tracking-tight text-neutral-100">Channel performance</div>
        <div className="mt-0.5 text-[12px] text-neutral-500">Messages sent &amp; received per channel · last 7 days</div>
        <ChartInsight>
          <strong className="font-medium text-neutral-200">What the numbers mean:</strong> This counts{" "}
          <span className="text-neutral-300">conversation messages</span> (inbound + outbound), not new leads. When the
          tooltip shows <span className="text-emerald-300">WhatsApp: 15</span> on a day, that means 15 WhatsApp messages
          were logged that day — Vaani replies, buyer texts, templates, and team messages all count. Instagram and
          Facebook are tracked separately when those channels are connected.
        </ChartInsight>
        <div className="mt-4 h-[220px] min-w-0 sm:mt-5 sm:h-[268px]">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={channelPerformance} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
              <defs>
                <linearGradient id="waFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#5eb88a" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#2d5c45" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="igFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#c496d4" stopOpacity={0.32} />
                  <stop offset="100%" stopColor="#6b4a78" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="fbFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#6b9ee8" stopOpacity={0.34} />
                  <stop offset="100%" stopColor="#2d4a6e" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={gridStroke} vertical={false} strokeDasharray="3 6" />
              <XAxis dataKey="date" axisLine={false} tickLine={false} tick={axisTick} dy={6} />
              <YAxis
                allowDecimals={false}
                domain={[0, channelYMax]}
                axisLine={false}
                tickLine={false}
                tick={axisTick}
                width={countAxisWidth(channelYMax)}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ stroke: "rgba(255,255,255,0.08)", strokeWidth: 1 }} />
              <Area
                type="monotone"
                dataKey="whatsapp"
                name="WhatsApp messages"
                stackId="1"
                stroke="#6bc49a"
                strokeWidth={2}
                fill="url(#waFill)"
              />
              <Area
                type="monotone"
                dataKey="instagram"
                name="Instagram messages"
                stackId="1"
                stroke="#c9a3dc"
                strokeWidth={2}
                fill="url(#igFill)"
              />
              <Area
                type="monotone"
                dataKey="facebook"
                name="Facebook messages"
                stackId="1"
                stroke="#7eb0ef"
                strokeWidth={2}
                fill="url(#fbFill)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
