import AutomationVaaniClient from "@/components/dashboard/automation/AutomationVaaniClient";

export default function AutomationPage() {
  return (
    <div className="p-3 pt-0 text-white sm:p-8">
      <div className="mb-6 sm:mb-8">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-400/80">Automation</p>
        <p className="mt-2 text-[13px] text-[#737373]">How Vaani runs your front line while you close deals.</p>
      </div>
      <AutomationVaaniClient />
    </div>
  );
}
