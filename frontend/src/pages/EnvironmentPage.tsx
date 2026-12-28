import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Download,
  Droplets,
  Gauge,
  Radio,
  RefreshCw,
  Thermometer,
  TrendingDown,
  TrendingUp,
  Wind,
} from "lucide-react";
import type { LiveTelemetryState } from "../lib/useTelemetry";
import type { SensorReading, SensorStatus } from "../types/api";
import { apiGet, apiSend } from "../lib/api";
import { fmtAge, fmtGas, toLocalInputValue } from "../lib/format";
import { METRIC_SPECS, type MetricKey, SensorChart } from "../components/SensorChart";

const PRESETS = [
  { label: "1H", hours: 1 },
  { label: "6H", hours: 6 },
  { label: "24H", hours: 24 },
  { label: "7D", hours: 168 },
  { label: "30D", hours: 720 },
  { label: "All", hours: 0 },
];

export function EnvironmentPage({ telemetry }: { telemetry: LiveTelemetryState }) {
  const { environment } = telemetry;
  const [readings, setReadings] = useState<SensorReading[]>([]);
  const [matched, setMatched] = useState(0);
  const [loading, setLoading] = useState(true);
  const [activeHours, setActiveHours] = useState<number | null>(24);
  const [fromVal, setFromVal] = useState("");
  const [toVal, setToVal] = useState("");
  const [scaleMode, setScaleMode] = useState<"auto" | "fixed">("auto");
  const [enabled, setEnabled] = useState<Record<MetricKey, boolean>>({
    temperature_c: true,
    humidity_pct: true,
    pressure_hpa: false,
    gas_ohms: false,
  });
  const [restarting, setRestarting] = useState(false);
  const [restartMsg, setRestartMsg] = useState<string | null>(null);
  const [localSensor, setLocalSensor] = useState<SensorStatus | null>(null);

  const sensor = localSensor || environment?.sensor || null;
  const latest = environment?.latest;
  const derived = environment?.derived;

  const loadRange = useCallback(async (fromIso?: string, toIso?: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (fromIso) qs.set("from", fromIso);
      if (toIso) qs.set("to", toIso);
      const data = await apiGet<{
        from: string;
        to: string;
        matched: number;
        readings: SensorReading[];
      }>(`/api/readings${qs.toString() ? `?${qs.toString()}` : ""}`);
      setReadings(data.readings || []);
      setMatched(data.matched || 0);
      if (data.from) setFromVal(toLocalInputValue(Date.parse(data.from)));
      if (data.to) setToVal(toLocalInputValue(Date.parse(data.to)));
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHours = useCallback(
    async (hours: number) => {
      setActiveHours(hours);
      if (hours === 0) {
        try {
          const meta = await apiGet<{ first: string | null; last: string | null }>("/api/meta");
          if (meta.first && meta.last) {
            loadRange(meta.first, meta.last);
            return;
          }
        } catch {
          // fallback
        }
        const now = new Date();
        loadRange(new Date(now.getTime() - 720 * 3600 * 1000).toISOString(), now.toISOString());
        return;
      }
      const now = new Date();
      const start = new Date(now.getTime() - hours * 3600 * 1000);
      loadRange(start.toISOString(), now.toISOString());
    },
    [loadRange]
  );

  const summaryStats = useMemo(() => {
    return METRIC_SPECS.map((spec) => {
      const vals = readings
        .map((r) => r[spec.key])
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      if (!vals.length) return { spec, min: null, avg: null, max: null };
      const sum = vals.reduce((a, b) => a + b, 0);
      return {
        spec,
        min: Math.min(...vals),
        avg: sum / vals.length,
        max: Math.max(...vals),
      };
    });
  }, [readings]);

  useEffect(() => {
    loadHours(24);
  }, [loadHours]);

  const toggleMetric = (key: MetricKey) => {
    setEnabled((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!Object.values(next).some(Boolean)) return prev;
      return next;
    });
  };

  const applyCustomRange = () => {
    if (!fromVal || !toVal) return;
    setActiveHours(null);
    loadRange(new Date(fromVal).toISOString(), new Date(toVal).toISOString());
  };

  const handleRestartSensor = async () => {
    setRestarting(true);
    setRestartMsg(null);
    try {
      const res = await apiSend<{ ok: boolean; sensor?: SensorStatus }>("/api/sensor/restart", "POST");
      if (res.sensor) setLocalSensor(res.sensor);
      setRestartMsg("Logger service restarted successfully.");
    } catch (err) {
      setRestartMsg(err instanceof Error ? err.message : "Failed to restart logger");
    } finally {
      setRestarting(false);
    }
  };

  const exportUrl = (() => {
    const qs = new URLSearchParams();
    if (fromVal) qs.set("from", new Date(fromVal).toISOString());
    if (toVal) qs.set("to", new Date(toVal).toISOString());
    return `/api/readings.csv${qs.toString() ? `?${qs.toString()}` : ""}`;
  })();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Environment
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            BME680 temperature, humidity, barometric pressure, and VOC air quality.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={exportUrl}
            className="btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </a>
          <button
            onClick={handleRestartSensor}
            disabled={restarting}
            className="btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${restarting ? "animate-spin" : ""}`} />
            Restart Logger
          </button>
        </div>
      </div>

      {restartMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-xs font-medium text-[var(--accent-emerald)]">
          {restartMsg}
        </div>
      )}

      {/* 4 Primary Sensor Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="card p-4">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] mb-2">
            <Thermometer className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            Temperature
          </div>
          <div className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
            {latest?.temperature_c != null ? `${latest.temperature_c.toFixed(2)}°C` : "—"}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">
            Feels like {derived?.feels_like_c != null ? `${derived.feels_like_c.toFixed(1)}°C` : "—"}
          </div>
        </div>

        <div className="card p-4">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] mb-2">
            <Droplets className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            Relative Humidity
          </div>
          <div className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
            {latest?.humidity_pct != null ? `${latest.humidity_pct.toFixed(1)}%` : "—"}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">
            Dew point {derived?.dew_point_c != null ? `${derived.dew_point_c.toFixed(1)}°C` : "—"}
          </div>
        </div>

        <div className="card p-4">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] mb-2">
            <Gauge className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            Barometric Pressure
          </div>
          <div className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
            {latest?.pressure_hpa != null ? `${latest.pressure_hpa.toFixed(1)}` : "—"}
            <span className="text-sm font-normal text-[var(--text-muted)] ml-1">hPa</span>
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1 flex items-center gap-1 capitalize">
            {derived?.pressure_trend === "rising" && (
              <TrendingUp className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
            )}
            {derived?.pressure_trend === "falling" && (
              <TrendingDown className="w-3.5 h-3.5 text-[var(--accent-amber)]" />
            )}
            Trend: {derived?.pressure_trend || "steady"}
          </div>
        </div>

        <div className="card p-4">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] mb-2">
            <Wind className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            Air Quality (VOC)
          </div>
          <div className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
            {derived?.iaq_score != null ? `${derived.iaq_score}` : "—"}
            <span className="text-sm font-normal text-[var(--text-muted)] ml-1">/100</span>
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">
            {derived?.iaq_label || "Warming"} · {fmtGas(latest?.gas_ohms)}
          </div>
        </div>
      </div>

      {/* Historical Chart Card */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {METRIC_SPECS.map((spec) => {
              const on = enabled[spec.key];
              return (
                <button
                  key={spec.key}
                  onClick={() => toggleMetric(spec.key)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border flex items-center gap-2 transition-colors cursor-pointer ${
                    on
                      ? "bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-primary)]"
                      : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]/50"
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full inline-block"
                    style={{ backgroundColor: on ? spec.color : "var(--text-muted)" }}
                  />
                  {spec.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex p-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              {(["auto", "fixed"] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setScaleMode(mode)}
                  className={`px-2.5 py-1 rounded-sm text-xs font-medium capitalize cursor-pointer ${
                    scaleMode === mode
                      ? "bg-[var(--bg-card)] text-[var(--text-primary)]"
                      : "text-[var(--text-muted)]"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            <div className="flex p-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  onClick={() => loadHours(p.hours)}
                  className={`px-2.5 py-1 rounded-sm text-xs font-medium cursor-pointer transition-colors ${
                    activeHours === p.hours
                      ? "bg-[var(--text-primary)] text-[var(--bg-canvas)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="surface-tile p-4">
          {loading ? (
            <div className="h-[300px] flex items-center justify-center text-sm text-[var(--text-muted)]">
              Loading sensor history…
            </div>
          ) : (
            <SensorChart readings={readings} enabled={enabled} scaleMode={scaleMode} />
          )}
        </div>

        {/* Min / Avg / Max Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {summaryStats.map(({ spec, min, avg, max }) => (
            <div key={spec.key} className="surface-tile px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: spec.color }} />
                {spec.label}
              </div>
              <div className="flex items-center justify-between gap-2 font-mono-num text-[11px]">
                <span className="text-[var(--text-muted)]">
                  Min <strong className="text-[var(--text-primary)]">{spec.format(min)}</strong>
                </span>
                <span className="text-[var(--text-muted)]">
                  Avg <strong className="text-[var(--text-primary)]">{spec.format(avg)}</strong>
                </span>
                <span className="text-[var(--text-muted)]">
                  Max <strong className="text-[var(--text-primary)]">{spec.format(max)}</strong>
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* Custom Range */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="datetime-local"
              value={fromVal}
              onChange={(e) => setFromVal(e.target.value)}
              className="input-field px-3 py-1.5 text-xs font-mono-num"
            />
            <span className="text-[var(--text-muted)]">to</span>
            <input
              type="datetime-local"
              value={toVal}
              onChange={(e) => setToVal(e.target.value)}
              className="input-field px-3 py-1.5 text-xs font-mono-num"
            />
            <button onClick={applyCustomRange} className="btn-secondary px-3 py-1.5 text-xs">
              Apply Range
            </button>
          </div>
          <div className="font-mono-num text-[var(--text-muted)]">
            {matched.toLocaleString()} samples matched ({readings.length} plotted)
          </div>
        </div>
      </div>

      {/* Hardware Diagnostics */}
      <div className="card p-5">
        <div className="mb-4">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Radio className="w-4 h-4 text-[var(--text-muted)]" />
            I2C Hardware &amp; Logger Status
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">Sensor bus health and daemon telemetry</p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: "State", value: (sensor?.state || "unknown").toUpperCase() },
            { label: "I2C Bus", value: `I2C-${sensor?.i2c_bus ?? 1} @ ${sensor?.i2c_addr || "—"}` },
            { label: "Chip ID", value: sensor?.chip_id || "—" },
            { label: "Gas Heater", value: sensor?.heat_stable ? "Stable" : "Warming" },
            { label: "Last Sample", value: fmtAge(sensor?.last_sample_at) },
            { label: "Daemon PID", value: `${sensor?.service?.pid ?? "—"} (${sensor?.service?.active || "—"})` },
          ].map((item) => (
            <div key={item.label} className="surface-tile p-3">
              <div className="text-[11px] text-[var(--text-muted)]">{item.label}</div>
              <div className="font-mono-num text-xs font-semibold text-[var(--text-primary)] mt-1">
                {item.value}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
