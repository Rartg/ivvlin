"use client";

import Link from "next/link";
import {
  Bot,
  Calendar,
  MessageCircle,
  Sparkles,
  Target,
  Zap,
  ArrowRight,
  Clock,
  Shield,
} from "lucide-react";

const CAPABILITIES = [
  {
    icon: Zap,
    title: "Instant first response",
    description:
      "Every new enquiry gets a warm WhatsApp reply in seconds — day or night — so buyers never wait on a cold lead form.",
    accent: "from-violet-500/25 to-violet-950/10 border-violet-500/25",
    iconColor: "text-violet-300",
  },
  {
    icon: Target,
    title: "Smart qualification",
    description:
      "Vaani reads intent, budget, and project interest, then scores and routes leads so your team focuses on the hottest conversations.",
    accent: "from-sky-500/20 to-sky-950/10 border-sky-500/25",
    iconColor: "text-sky-300",
  },
  {
    icon: Calendar,
    title: "Site visit orchestration",
    description:
      "Books visits, sends reminders, handles reschedules, and follows up after no-shows — all coordinated with your pipeline.",
    accent: "from-emerald-500/20 to-emerald-950/10 border-emerald-500/25",
    iconColor: "text-emerald-300",
  },
  {
    icon: Clock,
    title: "Persistent follow-ups",
    description:
      "Structured nurture sequences keep warm leads engaged until they reply, book, or ask for a human advisor.",
    accent: "from-amber-500/15 to-amber-950/10 border-amber-500/25",
    iconColor: "text-amber-200",
  },
] as const;

const CHANNELS = [
  { label: "WhatsApp", color: "bg-emerald-500/20 text-emerald-200 ring-emerald-500/30" },
  { label: "Meta Lead Ads", color: "bg-blue-500/20 text-blue-200 ring-blue-500/30" },
  { label: "Instagram", color: "bg-pink-500/20 text-pink-200 ring-pink-500/30" },
  { label: "Facebook", color: "bg-indigo-500/20 text-indigo-200 ring-indigo-500/30" },
] as const;

export default function AutomationVaaniClient() {
  return (
    <div className="space-y-8 pb-10 sm:space-y-10">
      <div className="relative overflow-hidden rounded-3xl border border-violet-500/20 bg-gradient-to-br from-violet-950/50 via-[#0c0c10] to-[#050508] p-6 sm:p-10 md:p-12">
        <div className="pointer-events-none absolute -left-24 top-0 h-72 w-72 rounded-full bg-violet-600/25 blur-[100px]" />
        <div className="pointer-events-none absolute -right-16 bottom-0 h-56 w-56 rounded-full bg-sky-500/15 blur-[80px]" />
        <div className="relative flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/35 bg-violet-500/10 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-violet-200">
              <Sparkles className="size-3.5" />
              Vaani · 24/7 sales employee
            </div>
            <h1 className="mt-5 text-[26px] font-semibold leading-tight tracking-tight text-white sm:text-[34px] md:text-[40px]">
              Your always-on sales engine
            </h1>
            <p className="mt-4 text-[15px] leading-relaxed text-[#a3a3a3]">
              Vaani works inside Ivvlin to greet leads, qualify interest, book site visits, and nurture conversations —
              while your team stays in control from the inbox and pipeline.
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              {CHANNELS.map((c) => (
                <span
                  key={c.label}
                  className={`rounded-full px-3 py-1 text-[11px] font-medium ring-1 ring-inset ${c.color}`}
                >
                  {c.label}
                </span>
              ))}
            </div>
          </div>
          <div className="relative mx-auto flex h-36 w-36 shrink-0 items-center justify-center sm:h-44 sm:w-44">
            <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-violet-500/40 via-fuchsia-500/20 to-transparent blur-md" />
            <div className="relative flex h-full w-full items-center justify-center rounded-full border border-violet-400/30 bg-gradient-to-b from-violet-500/20 to-[#0a0a0a] shadow-[0_0_60px_rgba(139,92,246,0.35)]">
              <Bot className="size-16 text-violet-200 sm:size-20" strokeWidth={1.25} />
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {CAPABILITIES.map((cap) => {
          const Icon = cap.icon;
          return (
            <article
              key={cap.title}
              className={`rounded-2xl border bg-gradient-to-br p-5 sm:p-6 ${cap.accent}`}
            >
              <div className={`inline-flex rounded-xl border border-white/10 bg-black/30 p-2.5 ${cap.iconColor}`}>
                <Icon className="size-5" strokeWidth={1.75} />
              </div>
              <h2 className="mt-4 text-[16px] font-semibold text-white">{cap.title}</h2>
              <p className="mt-2 text-[13px] leading-relaxed text-[#9ca3af]">{cap.description}</p>
            </article>
          );
        })}
      </div>

      <section className="rounded-2xl border border-white/[0.08] bg-gradient-to-r from-[#111] via-[#0d0d0d] to-[#111] p-6 sm:p-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#737373]">
              <Shield className="size-3.5 text-emerald-400/80" />
              Human in the loop
            </div>
            <h3 className="mt-2 text-[18px] font-semibold text-white">You stay in command</h3>
            <p className="mt-2 max-w-lg text-[13px] leading-relaxed text-[#888]">
              When an advisor takes over a chat, Vaani steps back. Campaigns, credits, and visit actions all respect your
              team&apos;s decisions in the dashboard.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row md:flex-col">
            <Link
              href="/dashboard/conversations"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-violet-500/35 bg-violet-500/15 px-5 py-3 text-[13px] font-medium text-violet-100 transition-colors hover:bg-violet-500/25"
            >
              <MessageCircle className="size-4" />
              Open inbox
              <ArrowRight className="size-4 opacity-70" />
            </Link>
            <Link
              href="/dashboard/campaigns"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-5 py-3 text-[13px] font-medium text-[#d4d4d4] transition-colors hover:bg-white/[0.08]"
            >
              View campaigns
              <ArrowRight className="size-4 opacity-70" />
            </Link>
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-white/[0.06] bg-[#0a0a0a] px-5 py-5 text-center">
          <p className="text-[28px] font-light tabular-nums text-white">&lt;3s</p>
          <p className="mt-1 text-[11px] uppercase tracking-[0.12em] text-[#525252]">Typical first reply</p>
        </div>
        <div className="rounded-2xl border border-white/[0.06] bg-[#0a0a0a] px-5 py-5 text-center">
          <p className="text-[28px] font-light tabular-nums text-violet-200">24/7</p>
          <p className="mt-1 text-[11px] uppercase tracking-[0.12em] text-[#525252]">Coverage</p>
        </div>
        <div className="rounded-2xl border border-white/[0.06] bg-[#0a0a0a] px-5 py-5 text-center">
          <p className="text-[28px] font-light tabular-nums text-emerald-200">1</p>
          <p className="mt-1 text-[11px] uppercase tracking-[0.12em] text-[#525252]">Voice across channels</p>
        </div>
      </section>
    </div>
  );
}
