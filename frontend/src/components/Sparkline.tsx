import { useId } from "react";

interface SparklineProps {
  values: (number | null | undefined)[];
  color?: string;
  height?: number;
  min?: number;
  max?: number;
  showGrid?: boolean;
  secondaryValues?: (number | null | undefined)[];
  secondaryColor?: string;
}

function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

export function Sparkline({
  values,
  color = "var(--accent-indigo)",
  height = 56,
  min,
  max,
  showGrid = false,
  secondaryValues,
  secondaryColor = "var(--accent-amber)",
}: SparklineProps) {
  const gradId = useId();
  const width = 320;
  const padY = 6;

  const clean = values.map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null));
  const cleanSec = secondaryValues?.map((v) =>
    typeof v === "number" && Number.isFinite(v) ? v : null
  );

  const allNums = [
    ...clean.filter((v): v is number => v !== null),
    ...(cleanSec?.filter((v): v is number => v !== null) ?? []),
  ];

  const lo = min ?? (allNums.length ? Math.min(...allNums) : 0);
  const hiRaw = max ?? (allNums.length ? Math.max(...allNums) : 100);
  const hi = hiRaw <= lo ? lo + 1 : hiRaw;

  const build = (series: (number | null)[]) => {
    const n = Math.max(2, series.length);
    const pts: { x: number; y: number }[] = [];
    series.forEach((v, i) => {
      if (v === null) return;
      const x = (i / (n - 1)) * width;
      const norm = (v - lo) / (hi - lo);
      const y = height - padY - Math.max(0, Math.min(1, norm)) * (height - padY * 2);
      pts.push({ x, y });
    });
    if (!pts.length) return { line: "", area: "", last: null as { x: number; y: number } | null };
    const line = smoothPath(pts);
    const area = `${line} L${pts[pts.length - 1].x.toFixed(1)},${height} L${pts[0].x.toFixed(1)},${height} Z`;
    return { line, area, last: pts[pts.length - 1] };
  };

  const primary = build(clean);
  const secondary = cleanSec ? build(cleanSec) : null;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="w-full overflow-visible block"
      style={{ height }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.14" />
          <stop offset="100%" stopColor={color} stopOpacity="0.0" />
        </linearGradient>
      </defs>

      {showGrid && (
        <g stroke="var(--border-subtle)" strokeWidth="1">
          <line x1="0" y1={height * 0.33} x2={width} y2={height * 0.33} />
          <line x1="0" y1={height * 0.66} x2={width} y2={height * 0.66} />
        </g>
      )}

      {primary.area && <path d={primary.area} fill={`url(#${gradId})`} />}

      {secondary?.line && (
        <path
          d={secondary.line}
          fill="none"
          stroke={secondaryColor}
          strokeWidth="1.4"
          strokeOpacity="0.65"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      )}

      {primary.line && (
        <path
          d={primary.line}
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      )}

      {primary.last && (
        <circle cx={primary.last.x} cy={primary.last.y} r="2.2" fill={color} />
      )}
    </svg>
  );
}
