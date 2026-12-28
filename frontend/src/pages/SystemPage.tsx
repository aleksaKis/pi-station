import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Cpu,
  HardDrive,
  Network,
  Search,
  Thermometer,
  Wifi,
  Zap,
  AlertCircle,
} from "lucide-react";
import type { LiveTelemetryState } from "../lib/useTelemetry";
import type { ProcessItem } from "../types/api";
import { apiGet } from "../lib/api";
import { fmtBytes, fmtRate, fmtUptime } from "../lib/format";
import { Sparkline } from "../components/Sparkline";
import { SegmentedBar } from "../components/SegmentedBar";

export function SystemPage({ telemetry }: { telemetry: LiveTelemetryState }) {
  const { host, history } = telemetry;
  const [processes, setProcesses] = useState<ProcessItem[]>([]);
  const [procQuery, setProcQuery] = useState("");
  const [sortBy, setSortBy] = useState<"cpu_pct" | "mem_pct" | "pid">("cpu_pct");

  useEffect(() => {
    let active = true;
    const load = () => {
      apiGet<{ processes: ProcessItem[] }>("/api/processes?limit=35")
        .then((res) => {
          if (active) setProcesses(res.processes || []);
        })
        .catch(() => {});
    };
    load();
    const id = window.setInterval(load, 4000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  const filteredProcs = useMemo(() => {
    const q = procQuery.trim().toLowerCase();
    const list = q
      ? processes.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.command.toLowerCase().includes(q) ||
            p.user.toLowerCase().includes(q) ||
            String(p.pid).includes(q)
        )
      : processes;
    return [...list].sort((a, b) => b[sortBy] - a[sortBy]);
  }, [processes, procQuery, sortBy]);

  const rpi = host?.rpi;
  const throttleFlags = [
    { label: "Under-voltage active", active: Boolean(rpi?.under_voltage_now), severity: "crit" },
    { label: "ARM frequency capped", active: Boolean(rpi?.freq_capped_now), severity: "warn" },
    { label: "Throttling active", active: Boolean(rpi?.throttled_now), severity: "crit" },
    { label: "Soft temp limit active", active: Boolean(rpi?.soft_temp_limit_now), severity: "warn" },
    { label: "Under-voltage since boot", active: Boolean(rpi?.under_voltage_occurred), severity: "warn" },
    { label: "Freq capped since boot", active: Boolean(rpi?.freq_capped_occurred), severity: "warn" },
    { label: "Throttled since boot", active: Boolean(rpi?.throttled_occurred), severity: "warn" },
    { label: "Soft temp since boot", active: Boolean(rpi?.soft_temp_limit_occurred), severity: "warn" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Pi Telemetry
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            {host?.model || "Raspberry Pi"} · {host?.os || "Linux"} · {host?.kernel || ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="px-2.5 py-1 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
            Uptime{" "}
            <strong className="font-mono-num text-[var(--text-primary)] ml-1">
              {fmtUptime(host?.uptime_s)}
            </strong>
          </span>
          <span className="px-2.5 py-1 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
            Load{" "}
            <strong className="font-mono-num text-[var(--text-primary)] ml-1">
              {host?.load?.join(" / ") || "—"}
            </strong>
          </span>
        </div>
      </div>

      {/* Live History Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="card p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <Cpu className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              CPU Utilization
            </span>
            <span className="font-mono-num text-xs text-[var(--text-muted)]">
              {host?.cpu_mhz ? `${host.cpu_mhz} / ${host.cpu_max_mhz ?? 2400} MHz` : "—"}
            </span>
          </div>
          <div className="font-mono-num text-3xl font-semibold mb-4">
            {host?.cpu_pct != null ? `${host.cpu_pct.toFixed(1)}%` : "—"}
          </div>
          <Sparkline
            values={history.map((h) => h.cpu_pct)}
            color="var(--text-primary)"
            min={0}
            max={100}
            height={82}
            showGrid
          />
          <div className="mt-4 pt-4 border-t border-[var(--border-subtle)] grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(host?.cores_pct || []).map((pct, idx) => (
              <div key={idx} className="surface-tile p-2.5">
                <div className="flex justify-between font-mono-num text-[11px] mb-1.5">
                  <span className="text-[var(--text-muted)]">C{idx}</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {pct != null ? `${pct.toFixed(0)}%` : "—"}
                  </span>
                </div>
                <SegmentedBar pct={pct ?? 0} height={4} />
              </div>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <Thermometer className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              Thermal &amp; Memory
            </span>
            <span className="font-mono-num text-xs text-[var(--text-muted)]">
              RAM {host?.mem_pct?.toFixed(1) ?? "—"}%
            </span>
          </div>
          <div className="flex items-baseline gap-3 mb-4">
            <span className="font-mono-num text-3xl font-semibold text-[var(--text-primary)]">
              {host?.temp_c != null ? `${host.temp_c.toFixed(1)}°C` : "—"}
            </span>
            <span className="text-xs text-[var(--text-muted)] font-mono-num">
              {host?.rpi?.fan_rpm != null ? `Fan ${host.rpi.fan_rpm} RPM` : "Passive cooling"}
            </span>
          </div>
          <Sparkline
            values={history.map((h) => h.temp_c)}
            secondaryValues={history.map((h) => h.mem_pct)}
            color="var(--accent-amber)"
            secondaryColor="var(--accent-blue)"
            min={0}
            max={100}
            height={82}
            showGrid
          />
          <div className="mt-4 pt-4 border-t border-[var(--border-subtle)] space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">RAM used / cached</span>
              <span className="font-mono-num text-[var(--text-primary)]">
                {fmtBytes(host?.mem_used)} / {fmtBytes(host?.mem_cached)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Swap</span>
              <span className="font-mono-num text-[var(--text-primary)]">
                {fmtBytes(host?.swap_used)} / {fmtBytes(host?.swap_total)} ({host?.swap_pct ?? 0}%)
              </span>
            </div>
          </div>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <Activity className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              Network &amp; Disk I/O
            </span>
            <span className="text-xs text-[var(--text-muted)]">Live stream</span>
          </div>
          <div className="flex items-baseline justify-between gap-2 mb-4 font-mono-num">
            <span className="text-2xl font-semibold text-[var(--text-primary)] whitespace-nowrap">
              ↓ {fmtRate(history[history.length - 1]?.rx_bps ?? 0)}
            </span>
            <span className="text-sm font-medium text-[var(--text-secondary)] whitespace-nowrap">
              ↑ {fmtRate(history[history.length - 1]?.tx_bps ?? 0)}
            </span>
          </div>
          <Sparkline
            values={history.map((h) => h.rx_bps)}
            secondaryValues={history.map((h) => h.tx_bps)}
            color="var(--accent-blue)"
            secondaryColor="var(--text-muted)"
            min={0}
            height={82}
            showGrid
          />
          <div className="mt-4 pt-4 border-t border-[var(--border-subtle)] space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-secondary)] shrink-0">Disk read / write</span>
              <span className="font-mono-num text-[var(--text-primary)] whitespace-nowrap">
                R {fmtRate(host?.disk_io?.read_bps)} · W {fmtRate(host?.disk_io?.write_bps)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-secondary)] shrink-0">Governor</span>
              <span className="font-mono-num text-[var(--text-primary)]">
                {host?.cpu_governor || "—"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* VideoCore Firmware Diagnostics */}
      <div className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Zap className="w-4 h-4 text-[var(--text-muted)]" />
              Power Integrity &amp; Firmware Diagnostics
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              VideoCore vcgencmd voltage, clocks, and 32-bit throttle flags
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono-num text-xs">
            <span className="px-2.5 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <span className="text-[var(--text-muted)] mr-1.5">Core</span>
              <strong className="text-[var(--text-primary)]">
                {rpi?.core_volts != null ? `${rpi.core_volts.toFixed(4)}V` : "—"}
              </strong>
            </span>
            <span className="px-2.5 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <span className="text-[var(--text-muted)] mr-1.5">ARM</span>
              <strong>{rpi?.arm_clock_mhz ?? host?.cpu_mhz ?? "—"} MHz</strong>
            </span>
            <span className="px-2.5 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <span className="text-[var(--text-muted)] mr-1.5">GPU</span>
              <strong>{rpi?.gpu_clock_mhz ?? "—"} MHz</strong>
            </span>
            <span className="px-2.5 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <span className="text-[var(--text-muted)] mr-1.5">Flags</span>
              <strong>{rpi?.throttled_hex || "N/A"}</strong>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {throttleFlags.map((flag) => (
            <div
              key={flag.label}
              className={`rounded-md px-3 py-2.5 border flex items-center justify-between gap-2 ${
                flag.active
                  ? flag.severity === "crit"
                    ? "border-rose-500/35 bg-rose-500/10"
                    : "border-amber-500/35 bg-amber-500/10"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
              }`}
            >
              <span className="text-xs font-medium text-[var(--text-secondary)]">{flag.label}</span>
              <span
                className={`inline-flex items-center gap-1 text-xs font-medium shrink-0 ${
                  flag.active
                    ? flag.severity === "crit"
                      ? "text-[var(--accent-rose)]"
                      : "text-[var(--accent-amber)]"
                    : "text-[var(--accent-emerald)]"
                }`}
              >
                {flag.active ? (
                  <>
                    <AlertCircle className="w-3.5 h-3.5" />
                    Tripped
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    OK
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Storage & Network Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="card p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-[var(--text-muted)]" />
              Mounted Storage
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">Block devices &amp; volumes</p>
          </div>
          <div className="space-y-3">
            {(host?.mounts || []).map((m) => (
              <div key={m.mount} className="surface-tile p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
                  <span className="font-mono-num font-semibold text-[var(--text-primary)] truncate">
                    {m.mount}{" "}
                    <span className="text-[var(--text-muted)] font-normal">
                      ({m.device} · {m.fstype})
                    </span>
                  </span>
                  <span className="font-mono-num text-[var(--text-secondary)] whitespace-nowrap">
                    {fmtBytes(m.used)} / {fmtBytes(m.total)} ({m.pct.toFixed(1)}%)
                  </span>
                </div>
                <SegmentedBar pct={m.pct} height={6} />
              </div>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Network className="w-4 h-4 text-[var(--text-muted)]" />
                Network Interfaces
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">Active links &amp; traffic</p>
            </div>
            {host?.wifi && (
              <div className="px-2.5 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs inline-flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
                <span className="font-medium">{host.wifi.ssid || host.wifi.interface}</span>
                <span className="font-mono-num text-[var(--text-muted)]">
                  {host.wifi.signal_dbm} dBm
                </span>
              </div>
            )}
          </div>

          <div className="space-y-3">
            {Object.entries(host?.net || {}).map(([name, info]) => (
              <div
                key={name}
                className="surface-tile p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="status-dot dot-emerald" />
                    <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                      {name}
                    </span>
                    {info.ip && (
                      <span className="font-mono-num text-[var(--text-secondary)]">{info.ip}</span>
                    )}
                    {info.speed_mbps && (
                      <span className="px-2 py-0.5 rounded-full bg-white/[0.05] font-mono-num text-[10px] text-[var(--text-muted)]">
                        {info.speed_mbps} Mbps
                      </span>
                    )}
                  </div>
                  <div className="font-mono-num text-[11px] text-[var(--text-muted)] mt-1">
                    Total ↓ {fmtBytes(info.rx_total)} · ↑ {fmtBytes(info.tx_total)}
                  </div>
                </div>
                <div className="text-right font-mono-num">
                  <div className="text-[var(--accent-sky)] font-medium">↓ {fmtRate(info.rx_bps)}</div>
                  <div className="text-[var(--accent-amber)] font-medium">↑ {fmtRate(info.tx_bps)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Top Processes */}
      <div className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold">Top Processes</h2>
            <p className="text-xs text-[var(--text-secondary)]">Live CPU and memory consumers</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={procQuery}
                onChange={(e) => setProcQuery(e.target.value)}
                placeholder="Filter process or PID…"
                className="input-field pl-9 pr-3 py-1.5 text-xs w-56"
              />
            </div>
            <div className="flex p-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              {(["cpu_pct", "mem_pct", "pid"] as const).map((col) => (
                <button
                  key={col}
                  onClick={() => setSortBy(col)}
                  className={`px-2.5 py-1 rounded-sm text-xs font-medium transition-colors cursor-pointer ${
                    sortBy === col
                      ? "bg-[var(--bg-card)] text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {col === "cpu_pct" ? "CPU" : col === "mem_pct" ? "Memory" : "PID"}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] font-medium">
                <th className="py-2.5 pr-4">PID</th>
                <th className="py-2.5 pr-4">User</th>
                <th className="py-2.5 pr-4">Process</th>
                <th className="py-2.5 pr-4 text-right">CPU</th>
                <th className="py-2.5 pr-4 text-right">Memory</th>
                <th className="py-2.5 pr-4 text-right">RSS</th>
                <th className="py-2.5">Command</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] font-mono-num">
              {filteredProcs.map((p) => (
                <tr key={p.pid} className="hover:bg-[var(--bg-surface)]/70 transition-colors">
                  <td className="py-2.5 pr-4 text-[var(--text-muted)]">{p.pid}</td>
                  <td className="py-2.5 pr-4 text-[var(--text-secondary)] font-sans">{p.user}</td>
                  <td className="py-2.5 pr-4 font-semibold text-[var(--text-primary)] font-sans">
                    {p.name}
                  </td>
                  <td className="py-2.5 pr-4 text-right text-[var(--accent-indigo)] font-medium">
                    {p.cpu_pct.toFixed(1)}%
                  </td>
                  <td className="py-2.5 pr-4 text-right text-[var(--accent-sky)] font-medium">
                    {p.mem_pct.toFixed(1)}%
                  </td>
                  <td className="py-2.5 pr-4 text-right text-[var(--text-secondary)] whitespace-nowrap">
                    {fmtBytes(p.rss_bytes)}
                  </td>
                  <td className="py-2.5 text-[var(--text-muted)] max-w-md truncate">{p.command}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
