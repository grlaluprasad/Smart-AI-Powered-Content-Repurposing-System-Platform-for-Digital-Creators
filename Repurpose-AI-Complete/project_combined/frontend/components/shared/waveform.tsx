export function Waveform({ bars = 24, className = "" }: { bars?: number; className?: string }) {
  return (
    <div className={`flex items-center gap-[3px] ${className}`}>
      {Array.from({ length: bars }).map((_, i) => (
        <span
          key={i}
          className="w-[2.5px] rounded-full bg-muted-foreground/40"
          style={{
            height: `${14 + Math.sin(i * 0.85) * 10 + 6}px`,
          }}
        />
      ))}
    </div>
  );
}
