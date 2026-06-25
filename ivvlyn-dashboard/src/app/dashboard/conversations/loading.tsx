export default function ConversationsLoading() {
  return (
    <div className="flex h-full min-h-0 w-full animate-pulse flex-col overflow-hidden bg-[#050507] p-1 sm:p-4">
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-hidden sm:gap-4 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
        <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-4">
          <div className="mb-3 h-10 rounded-lg bg-white/10" />
          <div className="mb-4 flex gap-2">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="h-7 w-16 rounded-full bg-white/10" />
            ))}
          </div>
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="mb-2 h-16 rounded-lg bg-white/[0.06]" />
          ))}
        </div>

        <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-4">
          <div className="mb-4 h-12 rounded-lg bg-white/10" />
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className={`mb-3 h-10 rounded-xl bg-white/[0.06] ${idx % 2 === 0 ? "mr-16" : "ml-16"}`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
