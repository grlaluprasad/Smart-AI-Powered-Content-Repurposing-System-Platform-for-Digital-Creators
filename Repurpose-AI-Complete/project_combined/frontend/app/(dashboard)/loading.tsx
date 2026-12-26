export default function DashboardLoading() {
  return (
    <div
      className="space-y-6 animate-pulse motion-reduce:animate-none"
      role="status"
      aria-live="polite"
      aria-label="Loading workspace content"
    >
      {/* Header skeleton */}
      <div className="space-y-2">
        <div className="h-3 w-24 rounded bg-secondary" />
        <div className="h-7 w-56 rounded bg-secondary" />
        <div className="h-4 w-80 max-w-full rounded bg-secondary/70" />
      </div>

      {/* Stat cards skeleton (matches dashboard grid to prevent CLS) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="rounded-xl border border-border bg-card p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-24 rounded bg-secondary" />
              <div className="h-8 w-8 rounded-lg bg-secondary/80" />
            </div>
            <div className="h-7 w-16 rounded bg-secondary" />
          </div>
        ))}
      </div>

      {/* Main content skeleton */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-border bg-card p-5 h-72" />
        <div className="rounded-xl border border-border bg-card p-5 h-72" />
      </div>

      <span className="sr-only">Loading...</span>
    </div>
  );
}
