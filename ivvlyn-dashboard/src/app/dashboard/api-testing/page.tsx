export const dynamic = "force-dynamic";
export const revalidate = 0;

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getUserWithProfile } from "@/lib/auth/getUser";
import { normalizeWhatsAppPhone, isValidWhatsAppPhone } from "@/lib/whatsapp/wa-link";
import { ApiTestingFrame } from "@/components/dashboard/ApiTestingFrame";

const FALLBACK_WA = "916265447844";
const CACHE_VERSION = "20260603-wa2";

async function resolveDemoWhatsAppNumber(): Promise<string> {
  const envCandidates = [
    process.env.SSP_CTWA_PHONE,
    process.env.NEXT_PUBLIC_DEMO_WHATSAPP_NUMBER,
    process.env.SSP_SALESPERSON_PHONE,
  ];

  for (const raw of envCandidates) {
    const n = normalizeWhatsAppPhone(raw ?? "");
    if (isValidWhatsAppPhone(n)) return n;
  }

  let candidate = FALLBACK_WA;

  const auth = await getUserWithProfile();
  const supabase = await createSupabaseServerClient();
  if (auth?.clientId && supabase) {
    const { data: clientRow } = await supabase
      .from("clients")
      .select("salesperson_phone")
      .eq("id", auth.clientId)
      .maybeSingle();

    const sp = normalizeWhatsAppPhone(
      (clientRow as { salesperson_phone?: string | null } | null)?.salesperson_phone ?? "",
    );
    if (isValidWhatsAppPhone(sp)) candidate = sp;
  }

  return isValidWhatsAppPhone(candidate) ? candidate : FALLBACK_WA;
}

export default async function ApiTestingPage() {
  const demoWaNumber = await resolveDemoWhatsAppNumber();

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#1f2333] bg-[#0f121a] p-4">
        <h1 className="text-[20px] font-semibold text-white">API Testing</h1>
        <p className="mt-1 text-[13px] text-[#9aa3bd]">
          Use this embedded demo to capture Meta Form and CTWA leads live. Submissions go to{" "}
          <code className="rounded bg-[#111827] px-1 py-0.5 text-[#dbe3ff]">/api/demo/live-capture</code>.
          WhatsApp opens to <span className="text-white">+{demoWaNumber}</span> (CTWA business line).
        </p>
        <p className="mt-2 text-[12px] text-[#6b7280]">
          If WhatsApp still fails on phone, open this link directly:{" "}
          <a
            className="text-emerald-400 underline"
            href={`https://wa.me/${demoWaNumber}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            wa.me/{demoWaNumber}
          </a>
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#1f2333] bg-black">
        <ApiTestingFrame demoWaNumber={demoWaNumber} cacheVersion={CACHE_VERSION} />
      </div>
    </div>
  );
}
