export default function LeadsLoading() {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[radial-gradient(circle_at_20%_0%,rgba(139,92,246,0.12),transparent_45%),radial-gradient(circle_at_80%_10%,rgba(56,189,248,0.08),transparent_35%),#050507] p-2 sm:p-4 animate-pulse">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-xl">
        <div className="mb-4 h-6 w-32 rounded-lg bg-white/10" />
        <div className="mb-4 h-10 w-full max-w-md rounded-lg bg-white/10" />
        <div className="mb-4 flex gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-8 w-20 rounded-full bg-white/10" />
          ))}
        </div>
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-14 rounded-xl bg-white/[0.06]" />
          ))}
        </div>
      </div>
    </div>
  );
}
