import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  Box,
  Cpu,
  ExternalLink,
  Film,
  Folder,
  Globe,
  HardDrive,
  Home,
  Network,
  Shield,
  Thermometer,
  Zap,
} from "lucide-react";
import type { LiveTelemetryState } from "../lib/useTelemetry";
import type { BookmarkItem, BookmarkStatus } from "../types/api";
import { apiGet } from "../lib/api";
import { fmtAge, fmtBytes, fmtGas, fmtRate, fmtUptime } from "../lib/format";
import { Sparkline } from "../components/Sparkline";
import { SegmentedBar } from "../components/SegmentedBar";
import { CameraPlayer } from "../components/CameraPlayer";

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  shield: Shield,
  home: Home,
  film: Film,
  box: Box,
  folder: Folder,
  globe: Globe,
};

export function OverviewPage({ telemetry }: { telemetry: LiveTelemetryState }) {
  const { host, history, environment, alerts } = telemetry;
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [bmStatus, setBmStatus] = useState<Record<string, BookmarkStatus>>({});

  useEffect(() => {
    apiGet<{ bookmarks: BookmarkItem[] }>("/api/bookmarks")
      .then((res) => setBookmarks(res.bookmarks || []))
      .catch(() => {});
    apiGet<{ statuses: Record<string, BookmarkStatus> }>("/api/bookmarks/status")
      .then((res) => setBmStatus(res.statuses || {}))
      .catch(() => {});
  }, []);

  const netEntries = Object.entries(host?.net || {});
  const totalRx = netEntries.reduce((s, [, v]) => s + (v.rx_bps || 0), 0);
  const totalTx = netEntries.reduce((s, [, v]) => s + (v.tx_bps || 0), 0);

  const latest = environment?.latest;
  const derived = environment?.derived;
  const sensor = environment?.sensor;

  const rpiOk =
    host?.rpi?.available &&
    !host.rpi.under_voltage_now &&
    !host.rpi.throttled_now &&
    !host.rpi.freq_capped_now;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Overview
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Real-time health, camera feed, indoor climate, and homelab services.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2.5 py-1 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
            Uptime{" "}
            <strong className="font-mono-num text-[var(--text-primary)] ml-1">
              {fmtUptime(host?.uptime_s)}
            </strong>
          </span>
          <span className="px-2.5 py-1 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
            Load{" "}
            <strong className="font-mono-num text-[var(--text-primary)] ml-1">
              {host?.load ? host.load.map((l) => l.toFixed(2)).join(" / ") : "—"}
            </strong>
          </span>
          {host?.rpi?.available && (
            <span
              className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1.5 font-medium border ${
                rpiOk
                  ? "bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--accent-emerald)]"
                  : "bg-rose-500/10 border-rose-500/30 text-[var(--accent-rose)]"
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span className="font-mono-num">
                {rpiOk ? `${host.rpi.core_volts?.toFixed(3) ?? "OK"}V` : `Throttled ${host.rpi.throttled_hex}`}
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Active Alerts */}
      {alerts.length > 0 && (
        <div className="space-y-2">
          {alerts.map((alert) => (
            <div
              key={alert.id}
              className={`px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 ${
                alert.severity === "critical"
                  ? "border-rose-500/30 bg-rose-500/10 text-[var(--accent-rose)]"
                  : "border-amber-500/30 bg-amber-500/10 text-[var(--accent-amber)]"
              }`}
            >
              <div className="flex items-center gap-2.5 text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="font-semibold">{alert.title}:</span>
                <span className="text-[var(--text-primary)]">{alert.message}</span>
              </div>
              <Link to="/system" className="text-xs font-medium underline shrink-0">
                Inspect
              </Link>
            </div>
          ))}
        </div>
      )}

      {/* 4 Hero Telemetry Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Link to="/system" className="card-interactive p-4 block">
          <div className="flex items-center justify-between mb-2.5">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <Cpu className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              CPU Load
            </span>
            <span className="font-mono-num text-xs text-[var(--text-muted)]">
              {host?.cpu_mhz ? `${host.cpu_mhz} MHz` : `${host?.cores ?? 4} cores`}
            </span>
          </div>
          <div className="flex items-baseline justify-between mb-3">
            <span className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
              {host?.cpu_pct != null ? `${host.cpu_pct.toFixed(1)}%` : "—"}
            </span>
            <span className="text-xs text-[var(--text-muted)] capitalize">
              {host?.cpu_governor || "active"}
            </span>
          </div>
          <Sparkline
            values={history.map((p) => p.cpu_pct)}
            color="var(--text-primary)"
            min={0}
            max={100}
            height={44}
          />
        </Link>

        <Link to="/system" className="card-interactive p-4 block">
          <div className="flex items-center justify-between mb-2.5">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <Thermometer className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              SoC Thermal
            </span>
            <span className="font-mono-num text-xs text-[var(--text-muted)]">
              {host?.rpi?.fan_rpm != null ? `${host.rpi.fan_rpm} RPM` : "ARM SoC"}
            </span>
          </div>
          <div className="flex items-baseline justify-between mb-3">
            <span className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
              {host?.temp_c != null ? `${host.temp_c.toFixed(1)}°C` : "—"}
            </span>
            <span className="text-xs font-medium text-[var(--accent-emerald)]">
              {host?.rpi?.throttled_hex === "0x0" ? "Healthy" : host?.rpi?.throttled_hex || "Nominal"}
            </span>
          </div>
          <Sparkline
            values={history.map((p) => p.temp_c)}
            color="var(--accent-amber)"
            min={25}
            max={85}
            height={44}
          />
        </Link>

        <Link to="/system" className="card-interactive p-4 block">
          <div className="flex items-center justify-between mb-2.5">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <HardDrive className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              Memory &amp; Disk
            </span>
            <span className="font-mono-num text-xs text-[var(--text-muted)] whitespace-nowrap">
              {fmtBytes(host?.mem_used)} / {fmtBytes(host?.mem_total, 0)}
            </span>
          </div>
          <div className="flex items-baseline justify-between mb-3.5">
            <span className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
              {host?.mem_pct != null ? `${host.mem_pct.toFixed(1)}%` : "—"}
            </span>
            <span className="font-mono-num text-xs text-[var(--text-secondary)]">
              Disk {host?.disk_pct != null ? `${host.disk_pct.toFixed(0)}%` : "—"}
            </span>
          </div>
          <div className="space-y-2.5 pt-1">
            <SegmentedBar pct={host?.mem_pct ?? 0} color="var(--accent-blue)" height={4} />
            <SegmentedBar pct={host?.disk_pct ?? 0} height={4} />
          </div>
        </Link>

        <Link to="/system" className="card-interactive p-4 block">
          <div className="flex items-center justify-between mb-2.5">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <Network className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              Network I/O
            </span>
            <span className="font-mono-num text-xs text-[var(--text-muted)]">
              {netEntries[0]?.[1]?.ip || "LAN"}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2 mb-3">
            <span className="font-mono-num text-xl font-semibold text-[var(--text-primary)] whitespace-nowrap">
              ↓ {fmtRate(totalRx)}
            </span>
            <span className="font-mono-num text-xs font-medium text-[var(--text-secondary)] whitespace-nowrap">
              ↑ {fmtRate(totalTx)}
            </span>
          </div>
          <Sparkline
            values={history.map((p) => p.rx_bps)}
            secondaryValues={history.map((p) => p.tx_bps)}
            color="var(--accent-blue)"
            secondaryColor="var(--text-muted)"
            min={0}
            height={44}
          />
        </Link>
      </div>

      {/* Camera + Indoor Environment Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 card p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Live Camera
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                MediaMTX WebRTC stream
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link to="/recordings" className="btn-secondary px-3 py-1.5 text-xs">
                Recordings
              </Link>
              <Link
                to="/camera"
                className="btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1"
              >
                Theater <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
          <CameraPlayer compact demo={host ? Boolean(host.demo) : null} />
        </div>

        <div className="xl:col-span-5 card p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Indoor Environment
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  BME680 atmospheric sensor
                </p>
              </div>
              <Link
                to="/environment"
                className="btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1"
              >
                Charts <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="surface-tile p-3.5">
                <div className="text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Temperature
                </div>
                <div className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
                  {latest?.temperature_c != null ? `${latest.temperature_c.toFixed(1)}°C` : "—"}
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-1">
                  Feels {derived?.feels_like_c != null ? `${derived.feels_like_c.toFixed(1)}°C` : "—"}
                </div>
              </div>

              <div className="surface-tile p-3.5">
                <div className="text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Humidity
                </div>
                <div className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
                  {latest?.humidity_pct != null ? `${latest.humidity_pct.toFixed(1)}%` : "—"}
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-1">
                  Dew point {derived?.dew_point_c != null ? `${derived.dew_point_c.toFixed(1)}°C` : "—"}
                </div>
              </div>

              <div className="surface-tile p-3.5">
                <div className="text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Pressure
                </div>
                <div className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
                  {latest?.pressure_hpa != null ? `${latest.pressure_hpa.toFixed(1)}` : "—"}
                  <span className="text-xs font-normal text-[var(--text-muted)] ml-1">hPa</span>
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-1 capitalize">
                  {derived?.pressure_trend || "Steady"}
                </div>
              </div>

              <div className="surface-tile p-3.5">
                <div className="text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Air Quality
                </div>
                <div className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
                  {derived?.iaq_score != null ? `${derived.iaq_score}` : "—"}
                  <span className="text-xs font-normal text-[var(--text-muted)] ml-1">/100</span>
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-1">
                  {derived?.iaq_label || "—"} · {fmtGas(latest?.gas_ohms)}
                </div>
              </div>
            </div>
          </div>

          <div className="pt-3.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 text-[var(--text-secondary)] truncate">
              <span
                className={`status-dot ${
                  sensor?.state === "ok"
                    ? "dot-emerald"
                    : sensor?.state === "warming"
                    ? "dot-amber"
                    : "dot-rose"
                }`}
              />
              {sensor?.summary || "Sensor standby"}
            </span>
            <span className="font-mono-num text-[var(--text-muted)] shrink-0 ml-2">
              {fmtAge(latest?.t)}
            </span>
          </div>
        </div>
      </div>

      {/* Homelab Launchpad */}
      <div className="card p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Homelab Services
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Quick links with live reachability status
            </p>
          </div>
          <Link to="/homelab" className="btn-secondary px-3 py-1.5 text-xs">
            Manage Hub
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          {bookmarks.map((bm) => {
            const Icon = ICON_MAP[bm.icon] || Globe;
            const st = bmStatus[bm.id];
            return (
              <a
                key={bm.id}
                href={bm.url}
                target="_blank"
                rel="noreferrer"
                className="surface-tile p-3.5 flex flex-col justify-between hover:border-[var(--border-strong)] hover:bg-[var(--bg-card-hover)] transition-all group"
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="w-7 h-7 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] flex items-center justify-center">
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="flex items-center gap-1.5 font-mono-num text-[11px] text-[var(--text-muted)]">
                    {st && (
                      <>
                        <span className={`status-dot ${st.online ? "dot-emerald" : "dot-rose"}`} />
                        {st.latency_ms != null ? `${st.latency_ms}ms` : st.online ? "Up" : "Down"}
                      </>
                    )}
                    <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                </div>
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    {bm.name}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                    {bm.description || bm.category}
                  </div>
                </div>
              </a>
            );
          })}
        </div>
      </div>
    </div>
  );
}
