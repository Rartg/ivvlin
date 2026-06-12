import { createSupabaseServerClient } from "@/lib/supabase/server";
import ChannelBadge from "@/components/shared/ChannelBadge";

export default async function SettingsPage() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return (
      <div className="p-8 pt-0 text-white">
        <p className="text-[13px] text-[#737373]">Configure Supabase env vars to load settings.</p>
      </div>
    );
  }

  const { data: authData } = await supabase.auth.getUser();
  const user = authData.user;
  if (!user) {
    return (
      <div className="p-8 pt-0 text-white">
        <p className="text-[13px] text-[#737373]">Please sign in again.</p>
      </div>
    );
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("client_id, full_name")
    .eq("id", user.id)
    .maybeSingle();

  const clientId = (profile as { client_id?: string | null } | null)?.client_id ?? null;
  if (!clientId) {
    return (
      <div className="p-8 pt-0 text-white">
        <p className="text-[13px] text-[#737373]">No client linked to this account.</p>
      </div>
    );
  }

  const { data: client } = await supabase
    .from("clients")
    .select("business_name, agent_name, whatsapp_phone_id, instagram_page_id, system_prompt, salesperson_phone")
    .eq("id", clientId)
    .maybeSingle();

  const typed = client as
    | {
        business_name?: string | null;
        agent_name?: string | null;
        whatsapp_phone_id?: string | null;
        instagram_page_id?: string | null;
        system_prompt?: string | null;
        salesperson_phone?: string | null;
      }
    | null;

  const channels = [
    typed?.whatsapp_phone_id ? "whatsapp" : null,
    typed?.instagram_page_id ? "instagram" : null,
  ].filter((v): v is "whatsapp" | "instagram" => !!v);

  const subject = encodeURIComponent("Request changes to dashboard settings");
  const body = encodeURIComponent(
    `Business: ${typed?.business_name ?? "Unknown"}\nAgent: ${typed?.agent_name ?? "Vaani"}\n\nPlease help update our configuration.`,
  );

  return (
    <div className="space-y-4 p-3 pt-0 text-white sm:space-y-6 sm:p-8">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-400/80">Workspace</p>
        <h1 className="mt-2 text-[20px] font-semibold tracking-tight sm:text-[22px]">Settings</h1>
        <p className="mt-2 text-[13px] text-[#a3a3a3]">Read-only client configuration from your live tenant.</p>
      </div>

      <section className="space-y-4 rounded-xl border border-[#1A1A1A] bg-[#0D0D0D] p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-4 text-[13px] md:grid-cols-2">
          <div>
            <div className="text-[11px] uppercase tracking-[0.14em] text-[#737373]">Agent name</div>
            <div className="mt-1 text-white">{typed?.agent_name ?? "Vaani"}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-[0.14em] text-[#737373]">Business name</div>
            <div className="mt-1 text-white">{typed?.business_name ?? "—"}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-[0.14em] text-[#737373]">Salesperson notification number</div>
            <div className="mt-1 text-white">{typed?.salesperson_phone ?? "—"}</div>
          </div>
        </div>
        <div>
          <div className="mb-2 text-[11px] uppercase tracking-[0.14em] text-[#737373]">Active channels</div>
          <div className="flex flex-wrap gap-2">
            {channels.length ? (
              channels.map((c) => <ChannelBadge key={c} channel={c} />)
            ) : (
              <span className="text-[13px] text-[#737373]">No channels configured</span>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-[#1A1A1A] bg-[#0D0D0D] p-4 sm:p-5">
        <div className="mb-2 text-[11px] uppercase tracking-[0.14em] text-[#737373]">System prompt (read-only)</div>
        <pre className="whitespace-pre-wrap rounded-lg border border-[#252525] bg-[#111] p-4 text-[12px] leading-6 text-[#d4d4d4]">
          {typed?.system_prompt || "No system prompt configured yet."}
        </pre>
      </section>

      <a
        href={`mailto:founder@ivvlin.com?subject=${subject}&body=${body}`}
        className="inline-flex items-center rounded-lg bg-[#6C5CE7] px-4 py-2 text-[13px] text-white transition-colors hover:bg-[#5b4bd6]"
      >
        Request changes
      </a>
    </div>
  );
}
