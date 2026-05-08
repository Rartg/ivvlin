export const dynamic = "force-dynamic";
export const revalidate = 0;

export default function ApiTestingPage() {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#1f2333] bg-[#0f121a] p-4">
        <h1 className="text-[20px] font-semibold text-white">API Testing</h1>
        <p className="mt-1 text-[13px] text-[#9aa3bd]">
          Use this embedded demo to capture Meta Form and CTWA leads live. Submissions go to{" "}
          <code className="rounded bg-[#111827] px-1 py-0.5 text-[#dbe3ff]">/api/demo/live-capture</code>.
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#1f2333] bg-black">
        <iframe
          title="Lead Capture Demo"
          src="/demo-capture/index.html?v=20260508-1548"
          className="h-[calc(100vh-220px)] min-h-[760px] w-full border-0"
        />
      </div>
    </div>
  );
}
