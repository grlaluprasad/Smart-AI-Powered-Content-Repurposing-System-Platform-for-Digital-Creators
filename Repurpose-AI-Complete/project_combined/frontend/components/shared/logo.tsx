import { cn } from "@/lib/utils";

/**
 * Editorial studio mark: burgundy film-frame badge with play glyph.
 * Matches the landing page mark across every workspace view.
 */
export function Logo({ className, showWordmark = true }: { className?: string; showWordmark?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <svg viewBox="0 0 36 36" fill="none" className="h-7 w-7 shrink-0" aria-hidden="true">
        <rect x="2" y="4" width="32" height="28" rx="9" fill="hsl(var(--accent))" />
        <rect x="8" y="9.5" width="4" height="4" rx="1" fill="#FFFFFF" fillOpacity="0.9" />
        <rect x="8" y="16" width="4" height="4" rx="1" fill="#FFFFFF" fillOpacity="0.9" />
        <rect x="8" y="22.5" width="4" height="4" rx="1" fill="#FFFFFF" fillOpacity="0.9" />
        <path d="M16 11.5L26 18L16 24.5V11.5Z" fill="#FFFFFF" />
      </svg>
      {showWordmark && (
        <span className="font-display text-sm font-semibold tracking-tight text-foreground">
          Repurpose<span className="font-serifEditorial italic font-normal text-accent text-base">.ai</span>
        </span>
      )}
    </div>
  );
}
