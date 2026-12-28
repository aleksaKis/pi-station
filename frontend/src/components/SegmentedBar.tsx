interface SegmentedBarProps {
  pct: number;
  segments?: number;
  color?: string;
  warnAt?: number;
  critAt?: number;
  height?: number;
}

export function SegmentedBar({
  pct,
  color,
  warnAt = 75,
  critAt = 90,
  height = 4,
}: SegmentedBarProps) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));

  const fillColor =
    color ??
    (clamped >= critAt
      ? "var(--accent-rose)"
      : clamped >= warnAt
      ? "var(--accent-amber)"
      : "var(--text-primary)");

  return (
    <div
      className="w-full rounded-xs overflow-hidden"
      style={{
        height,
        backgroundColor: "color-mix(in srgb, var(--text-muted) 22%, transparent)",
      }}
    >
      <div
        className="h-full transition-all duration-400 ease-out"
        style={{
          width: `${Math.max(clamped > 0 ? 1.5 : 0, clamped)}%`,
          backgroundColor: fillColor,
        }}
      />
    </div>
  );
}
