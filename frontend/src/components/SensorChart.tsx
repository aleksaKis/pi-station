import { useId, useMemo, useRef, useState } from "react";
import type { SensorReading } from "../types/api";
import { fmtDateTime, fmtGas, fmtShortTime } from "../lib/format";

export type MetricKey = "temperature_c" | "humidity_pct" | "pressure_hpa" | "gas_ohms";

export interface MetricSpec {
  key: MetricKey;
  label: string;
  short: string;
  unit: string;
  color: string;
  fixedMin: number;
  fixedMax: number;
  format: (v: number | null) => string;
}

export const METRIC_SPECS: MetricSpec[] = [
  {
    key: "temperature_c",
    label: "Temperature",
    short: "Temp",
    unit: "°C",
    color: "#e4e4e7",
    fixedMin: 10,
    fixedMax: 40,
    format: (v) => (v == null ? "—" : `${v.toFixed(1)}°C`),
  },
  {
    key: "humidity_pct",
    label: "Humidity",
    short: "Humidity",
    unit: "%",
    color: "#60a5fa",
    fixedMin: 0,
    fixedMax: 100,
    format: (v) => (v == null ? "—" : `${v.toFixed(1)}%`),
  },
  {
    key: "pressure_hpa",
    label: "Pressure",
    short: "Pressure",
    unit: "hPa",
    color: "#eab308",
    fixedMin: 980,
    fixedMax: 1040,
    format: (v) => (v == null ? "—" : `${v.toFixed(1)} hPa`),
  },
  {
    key: "gas_ohms",
    label: "Gas Resistance",
    short: "VOC",
    unit: "Ω",
    color: "#34d399",
    fixedMin: 0,
    fixedMax: 300000,
    format: (v) => fmtGas(v),
  },
];

interface SensorChartProps {
  readings: SensorReading[];
  enabled: Record<MetricKey, boolean>;
  scaleMode: "auto" | "fixed";
}

export function SensorChart({ readings, enabled, scaleMode }: SensorChartProps) {
  const uid = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 920;
  const height = 300;
  const padL = 52;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const activeSpecs = useMemo(
    () => METRIC_SPECS.filter((s) => enabled[s.key]),
    [enabled]
  );

  const bounds = useMemo(() => {
    const map: Record<MetricKey, { min: number; max: number }> = {
      temperature_c: { min: 10, max: 40 },
      humidity_pct: { min: 0, max: 100 },
      pressure_hpa: { min: 980, max: 1040 },
      gas_ohms: { min: 0, max: 300000 },
    };
    for (const spec of METRIC_SPECS) {
      if (scaleMode === "fixed") {
        map[spec.key] = { min: spec.fixedMin, max: spec.fixedMax };
      } else {
        const vals = readings
          .map((r) => r[spec.key])
          .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
        if (vals.length) {
          const lo = Math.min(...vals);
          const hi = Math.max(...vals);
          const pad = Math.max((hi - lo) * 0.14, spec.key === "gas_ohms" ? 4000 : 1);
          map[spec.key] = { min: lo - pad, max: hi + pad };
        }
      }
    }
    return map;
  }, [readings, scaleMode]);

  const times = useMemo(() => readings.map((r) => Date.parse(r.t)), [readings]);
  const tMin = times[0] ?? 0;
  const tMax = times[times.length - 1] ?? tMin + 1;
  const tSpan = Math.max(1, tMax - tMin);

  const xOf = (idx: number) => padL + ((times[idx] - tMin) / tSpan) * plotW;
  const yOf = (spec: MetricSpec, val: number) => {
    const { min, max } = bounds[spec.key];
    const norm = (val - min) / Math.max(1e-6, max - min);
    return padT + (1 - Math.max(0, Math.min(1, norm))) * plotH;
  };

  const paths = useMemo(() => {
    return activeSpecs.map((spec) => {
      let d = "";
      let firstX: number | null = null;
      let lastX: number | null = null;
      let open = false;
      for (let idx = 0; idx < readings.length; idx++) {
        const val = readings[idx][spec.key];
        if (typeof val !== "number" || !Number.isFinite(val)) {
          open = false;
          continue;
        }
        const x = xOf(idx);
        const y = yOf(spec, val);
        if (firstX === null) firstX = x;
        lastX = x;
        d += `${open ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)} `;
        open = true;
      }
      const area =
        d && firstX !== null && lastX !== null
          ? `${d} L${lastX.toFixed(1)},${(padT + plotH).toFixed(1)} L${firstX.toFixed(1)},${(
              padT + plotH
            ).toFixed(1)} Z`
          : "";
      return { spec, d, area };
    });
  }, [activeSpecs, readings, bounds]);

  const primarySpec = activeSpecs[0] ?? METRIC_SPECS[0];
  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const xTickCount = 6;

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!readings.length || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(padL, Math.min(width - padR, relX));
    const targetTime = tMin + ((clamped - padL) / plotW) * tSpan;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < times.length; i++) {
      const dist = Math.abs(times[i] - targetTime);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    setHoverIdx(best);
  };

  const hovered = hoverIdx !== null ? readings[hoverIdx] : null;
  const hoverX = hoverIdx !== null ? xOf(hoverIdx) : null;

  if (!readings.length) {
    return (
      <div className="h-[300px] flex items-center justify-center text-sm text-[var(--text-muted)]">
        No sensor samples available in this range.
      </div>
    );
  }

  return (
    <div className="relative select-none">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[300px] block cursor-crosshair"
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHoverIdx(null)}
      >
        <defs>
          {activeSpecs.map((spec) => (
            <linearGradient key={spec.key} id={`${uid}-${spec.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={spec.color} stopOpacity="0.18" />
              <stop offset="100%" stopColor={spec.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>

        {yTicks.map((frac) => {
          const y = padT + frac * plotH;
          const b = bounds[primarySpec.key];
          const val = b.max - frac * (b.max - b.min);
          const label =
            primarySpec.key === "gas_ohms"
              ? `${Math.round(val / 1000)}k`
              : val.toFixed(primarySpec.key === "pressure_hpa" ? 0 : 1);
          return (
            <g key={frac}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="var(--border-subtle)"
                strokeWidth="1"
              />
              <text
                x={padL - 10}
                y={y + 3.5}
                textAnchor="end"
                fill="var(--text-muted)"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
              >
                {label}
              </text>
            </g>
          );
        })}

        {Array.from({ length: xTickCount }).map((_, idx) => {
          const frac = idx / (xTickCount - 1);
          const x = padL + frac * plotW;
          const ms = tMin + frac * tSpan;
          const label =
            tSpan > 36 * 3600_000
              ? new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" })
              : fmtShortTime(new Date(ms).toISOString());
          return (
            <text
              key={idx}
              x={x}
              y={height - 10}
              textAnchor={idx === 0 ? "start" : idx === xTickCount - 1 ? "end" : "middle"}
              fill="var(--text-muted)"
              fontSize="11"
              fontFamily="JetBrains Mono, monospace"
            >
              {label}
            </text>
          );
        })}

        {paths.map(({ spec, d, area }) => (
          <g key={spec.key}>
            {activeSpecs.length <= 2 && area && (
              <path d={area} fill={`url(#${uid}-${spec.key})`} />
            )}
            <path
              d={d}
              fill="none"
              stroke={spec.color}
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </g>
        ))}

        {hoverX !== null && hovered && (
          <g>
            <line
              x1={hoverX}
              y1={padT}
              x2={hoverX}
              y2={padT + plotH}
              stroke="var(--border-strong)"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
            {activeSpecs.map((spec) => {
              const val = hovered[spec.key];
              if (typeof val !== "number") return null;
              return (
                <g key={spec.key}>
                  <circle cx={hoverX} cy={yOf(spec, val)} r="7" fill={spec.color} opacity="0.2" />
                  <circle
                    cx={hoverX}
                    cy={yOf(spec, val)}
                    r="4"
                    fill="var(--bg-card)"
                    stroke={spec.color}
                    strokeWidth="2.2"
                  />
                </g>
              );
            })}
          </g>
        )}
      </svg>

      {hovered && (
        <div className="pointer-events-none absolute top-3 right-3 rounded-md bg-[var(--bg-card)]/95 border border-[var(--border-strong)] px-3 py-2 text-xs shadow-lg backdrop-blur-sm">
          <div className="text-[var(--text-secondary)] font-medium mb-1.5 pb-1.5 border-b border-[var(--border-subtle)]">
            {fmtDateTime(hovered.t)}
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            {activeSpecs.map((spec) => (
              <div key={spec.key} className="flex items-center justify-between gap-2.5">
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span
                    className="w-2 h-2 rounded-full inline-block"
                    style={{ backgroundColor: spec.color }}
                  />
                  {spec.short}
                </span>
                <span className="font-mono-num text-[var(--text-primary)] font-semibold">
                  {spec.format(hovered[spec.key])}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
