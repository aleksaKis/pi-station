import { useEffect, useState } from "react";
import {
  Activity,
  ExternalLink,
  Plus,
  Power,
  Radio,
  RotateCcw,
  Save,
  Settings,
  Trash2,
  Zap,
} from "lucide-react";
import type { AppConfig, BookmarkStatus } from "../types/api";
import type { LiveTelemetryState } from "../lib/useTelemetry";
import { apiGet, apiSend } from "../lib/api";
import { Modal } from "../components/Modal";

export function HomelabPage({ telemetry }: { telemetry: LiveTelemetryState }) {
  const { info } = telemetry;
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [bmStatus, setBmStatus] = useState<Record<string, BookmarkStatus>>({});
  const [toast, setToast] = useState<string | null>(null);

  const [bmModal, setBmModal] = useState(false);
  const [bmForm, setBmForm] = useState({
    name: "",
    url: "http://",
    category: "Homelab",
    icon: "globe",
    description: "",
  });

  const [wolModal, setWolModal] = useState(false);
  const [wolForm, setWolForm] = useState({
    name: "",
    mac: "",
    ip: "",
    broadcast: "255.255.255.255",
    port: 9,
  });

  const [pingHost, setPingHost] = useState("1.1.1.1");
  const [pingResult, setPingResult] = useState<{
    ok: boolean;
    latency_ms?: number | null;
    output?: string;
    error?: string;
  } | null>(null);
  const [pinging, setPinging] = useState(false);

  const [powerModal, setPowerModal] = useState<"reboot" | "shutdown" | null>(null);

  const loadConfig = async () => {
    try {
      const cfg = await apiGet<AppConfig>("/api/config");
      setConfig(cfg);
      const st = await apiGet<{ statuses: Record<string, BookmarkStatus> }>("/api/bookmarks/status");
      setBmStatus(st.statuses || {});
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadConfig();
  }, []);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4500);
  };

  const handleAddBookmark = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiSend("/api/bookmarks", "POST", bmForm);
      setBmModal(false);
      setBmForm({ name: "", url: "http://", category: "Homelab", icon: "globe", description: "" });
      flash("Service bookmark added");
      await loadConfig();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to add bookmark");
    }
  };

  const handleDeleteBookmark = async (id: string) => {
    await apiSend(`/api/bookmarks/${encodeURIComponent(id)}`, "DELETE");
    flash("Bookmark removed");
    await loadConfig();
  };

  const handleAddWol = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiSend("/api/wol", "POST", wolForm);
      setWolModal(false);
      setWolForm({ name: "", mac: "", ip: "", broadcast: "255.255.255.255", port: 9 });
      flash("Wake-on-LAN host added");
      await loadConfig();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to add WoL host");
    }
  };

  const handleWake = async (id: string) => {
    try {
      const res = await apiSend<{ message: string }>(`/api/wol/${encodeURIComponent(id)}/wake`, "POST");
      flash(res.message);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Wake-on-LAN failed");
    }
  };

  const handleDeleteWol = async (id: string) => {
    await apiSend(`/api/wol/${encodeURIComponent(id)}`, "DELETE");
    flash("WoL host removed");
    await loadConfig();
  };

  const handlePing = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinging(true);
    try {
      const res = await apiSend<{ ok: boolean; latency_ms?: number | null; output?: string; error?: string }>(
        "/api/network/ping",
        "POST",
        { host: pingHost }
      );
      setPingResult(res);
    } catch (err) {
      setPingResult({ ok: false, error: err instanceof Error ? err.message : "Ping failed" });
    } finally {
      setPinging(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    try {
      const updated = await apiSend<AppConfig>("/api/config", "PUT", {
        station_name: config.station_name,
        location: config.location,
        thresholds: config.thresholds,
      });
      setConfig(updated);
      flash("Settings and alert thresholds saved");
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to save settings");
    }
  };

  const handlePowerConfirm = async () => {
    if (!powerModal) return;
    try {
      const res = await apiSend<{ message: string }>("/api/system/power", "POST", {
        action: powerModal,
        confirm: true,
      });
      flash(res.message);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Power action blocked");
    } finally {
      setPowerModal(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Home Server Hub
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Bookmarks, Wake-on-LAN, network diagnostics, alert thresholds, and power control.
          </p>
        </div>
        {toast && (
          <div className="px-3.5 py-2 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-xs font-medium text-[var(--accent-emerald)]">
            {toast}
          </div>
        )}
      </div>

      {/* Bookmarks */}
      <div className="card p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-base font-semibold">Service Bookmarks</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Shortcuts to your self-hosted apps with live status
            </p>
          </div>
          <button
            onClick={() => setBmModal(true)}
            className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Service
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {(config?.bookmarks || []).map((bm) => {
            const st = bmStatus[bm.id];
            return (
              <div
                key={bm.id}
                className="surface-tile p-4 flex items-start justify-between gap-2 hover:border-[var(--border-strong)] transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`status-dot ${st?.online ? "dot-emerald" : st ? "dot-rose" : "dot-muted"}`} />
                    <a
                      href={bm.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent-indigo)] inline-flex items-center gap-1 truncate"
                    >
                      {bm.name}
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>
                  <div className="font-mono-num text-[11px] text-[var(--text-muted)] truncate mt-1">
                    {bm.url}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] mt-1">
                    {bm.description || bm.category}
                  </div>
                </div>
                <button
                  onClick={() => handleDeleteBookmark(bm.id)}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--accent-rose)] hover:bg-rose-500/10 transition-colors cursor-pointer"
                  title="Remove bookmark"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Wake-on-LAN & Ping */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Zap className="w-4 h-4 text-[var(--text-muted)]" />
                Wake-on-LAN
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">Send magic packets to LAN hosts</p>
            </div>
            <button
              onClick={() => setWolModal(true)}
              className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Host
            </button>
          </div>
          <div className="space-y-2.5">
            {(config?.wol_devices || []).map((dev) => (
              <div
                key={dev.id}
                className="surface-tile px-4 py-3 flex items-center justify-between gap-2"
              >
                <div>
                  <div className="text-sm font-medium text-[var(--text-primary)]">{dev.name}</div>
                  <div className="font-mono-num text-xs text-[var(--text-muted)] mt-0.5">
                    {dev.mac} {dev.ip ? `· ${dev.ip}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleWake(dev.id)}
                    className="btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5"
                  >
                    <Radio className="w-3.5 h-3.5 text-[var(--accent-amber)]" />
                    Wake
                  </button>
                  <button
                    onClick={() => handleDeleteWol(dev.id)}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--accent-rose)] hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Activity className="w-4 h-4 text-[var(--text-muted)]" />
              Network Ping Probe
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">Check latency from the Raspberry Pi</p>
          </div>
          <form onSubmit={handlePing} className="flex gap-2 mb-3">
            <input
              value={pingHost}
              onChange={(e) => setPingHost(e.target.value)}
              placeholder="Hostname or IP (e.g. 192.168.1.1)"
              className="input-field flex-1 px-3.5 py-2 text-xs font-mono-num"
            />
            <button
              type="submit"
              disabled={pinging}
              className="btn-primary px-4 py-2 text-xs disabled:opacity-50"
            >
              {pinging ? "Probing…" : "Ping"}
            </button>
          </form>
          {pingResult && (
            <div className="surface-tile p-3.5 font-mono-num text-xs">
              <div className="flex items-center justify-between mb-2">
                <span
                  className={`font-semibold ${
                    pingResult.ok ? "text-[var(--accent-emerald)]" : "text-[var(--accent-rose)]"
                  }`}
                >
                  {pingResult.ok ? "Reachable" : "Unreachable"}
                </span>
                {pingResult.latency_ms != null && (
                  <span className="text-[var(--accent-sky)] font-medium">
                    {pingResult.latency_ms} ms
                  </span>
                )}
              </div>
              <pre className="text-[11px] text-[var(--text-muted)] whitespace-pre-wrap overflow-x-auto leading-relaxed">
                {pingResult.output || pingResult.error}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Settings & Power */}
      {config && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={handleSaveSettings} className="lg:col-span-2 card p-5 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Settings className="w-4 h-4 text-[var(--text-muted)]" />
                  Station Settings &amp; Thresholds
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Customize identity and alert limits
                </p>
              </div>
              <button
                type="submit"
                className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
              >
                <Save className="w-3.5 h-3.5" />
                Save Changes
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="block">
                <span className="text-[var(--text-secondary)] font-medium">Station Name</span>
                <input
                  value={config.station_name}
                  onChange={(e) => setConfig({ ...config, station_name: e.target.value })}
                  className="input-field mt-1.5 w-full px-3.5 py-2"
                />
              </label>
              <label className="block">
                <span className="text-[var(--text-secondary)] font-medium">Location Label</span>
                <input
                  value={config.location}
                  onChange={(e) => setConfig({ ...config, location: e.target.value })}
                  className="input-field mt-1.5 w-full px-3.5 py-2"
                />
              </label>
              <label className="block">
                <span className="text-[var(--text-secondary)] font-medium">SoC Temp Warning (°C)</span>
                <input
                  type="number"
                  value={config.thresholds.cpu_temp_warn_c}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      thresholds: { ...config.thresholds, cpu_temp_warn_c: Number(e.target.value) },
                    })
                  }
                  className="input-field mt-1.5 w-full px-3.5 py-2 font-mono-num"
                />
              </label>
              <label className="block">
                <span className="text-[var(--text-secondary)] font-medium">SoC Temp Critical (°C)</span>
                <input
                  type="number"
                  value={config.thresholds.cpu_temp_crit_c}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      thresholds: { ...config.thresholds, cpu_temp_crit_c: Number(e.target.value) },
                    })
                  }
                  className="input-field mt-1.5 w-full px-3.5 py-2 font-mono-num"
                />
              </label>
              <label className="block">
                <span className="text-[var(--text-secondary)] font-medium">Disk Usage Warning (%)</span>
                <input
                  type="number"
                  value={config.thresholds.disk_pct_warn}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      thresholds: { ...config.thresholds, disk_pct_warn: Number(e.target.value) },
                    })
                  }
                  className="input-field mt-1.5 w-full px-3.5 py-2 font-mono-num"
                />
              </label>
              <label className="block">
                <span className="text-[var(--text-secondary)] font-medium">Gas VOC Low Warning (Ω)</span>
                <input
                  type="number"
                  value={config.thresholds.gas_ohms_warn}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      thresholds: { ...config.thresholds, gas_ohms_warn: Number(e.target.value) },
                    })
                  }
                  className="input-field mt-1.5 w-full px-3.5 py-2 font-mono-num"
                />
              </label>
            </div>
          </form>

          <div className="card p-5 flex flex-col justify-between">
            <div>
              <div className="mb-3">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Power className="w-4 h-4 text-[var(--text-muted)]" />
                  Host Power
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">Safe maintenance controls</p>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed mb-4">
                Reboot or gracefully shut down the Raspberry Pi. Requires confirmation and{" "}
                <code className="font-mono-num text-[var(--text-primary)]">ENABLE_POWER_ACTIONS=1</code>.
              </p>
            </div>

            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs mb-1">
                <span
                  className={`status-dot ${
                    info?.power_actions_enabled ? "dot-emerald" : "dot-amber"
                  }`}
                />
                <span className="text-[var(--text-secondary)]">
                  {info?.power_actions_enabled ? "Armed" : "Locked (Safe Default)"}
                </span>
              </div>
              <button
                onClick={() => setPowerModal("reboot")}
                className="btn-secondary w-full py-2 text-xs flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[var(--accent-amber)]" />
                Reboot Host
              </button>
              <button
                onClick={() => setPowerModal("shutdown")}
                className="w-full py-2 rounded-md text-xs font-medium border border-rose-500/30 bg-rose-500/10 text-[var(--accent-rose)] hover:bg-rose-500/15 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Power className="w-3.5 h-3.5" />
                Shutdown Host
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <Modal open={bmModal} title="Add Homelab Service" onClose={() => setBmModal(false)}>
        <form onSubmit={handleAddBookmark} className="space-y-3.5 text-xs">
          <input
            required
            placeholder="Service Name (e.g. Grafana)"
            value={bmForm.name}
            onChange={(e) => setBmForm({ ...bmForm, name: e.target.value })}
            className="input-field w-full px-3.5 py-2.5"
          />
          <input
            required
            placeholder="URL (e.g. http://raspberrypi.local:3000)"
            value={bmForm.url}
            onChange={(e) => setBmForm({ ...bmForm, url: e.target.value })}
            className="input-field w-full px-3.5 py-2.5 font-mono-num"
          />
          <input
            placeholder="Short description"
            value={bmForm.description}
            onChange={(e) => setBmForm({ ...bmForm, description: e.target.value })}
            className="input-field w-full px-3.5 py-2.5"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBmModal(false)} className="btn-secondary px-4 py-2">
              Cancel
            </button>
            <button type="submit" className="btn-primary px-4 py-2">
              Add Service
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={wolModal} title="Add Wake-on-LAN Host" onClose={() => setWolModal(false)}>
        <form onSubmit={handleAddWol} className="space-y-3.5 text-xs">
          <input
            required
            placeholder="Host Name (e.g. Home NAS)"
            value={wolForm.name}
            onChange={(e) => setWolForm({ ...wolForm, name: e.target.value })}
            className="input-field w-full px-3.5 py-2.5"
          />
          <input
            required
            placeholder="MAC Address (AA:BB:CC:DD:EE:FF)"
            value={wolForm.mac}
            onChange={(e) => setWolForm({ ...wolForm, mac: e.target.value })}
            className="input-field w-full px-3.5 py-2.5 font-mono-num"
          />
          <input
            placeholder="IP Address (optional)"
            value={wolForm.ip}
            onChange={(e) => setWolForm({ ...wolForm, ip: e.target.value })}
            className="input-field w-full px-3.5 py-2.5 font-mono-num"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setWolModal(false)} className="btn-secondary px-4 py-2">
              Cancel
            </button>
            <button type="submit" className="btn-primary px-4 py-2">
              Add Host
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={powerModal !== null}
        title={`Confirm Host ${powerModal === "reboot" ? "Reboot" : "Shutdown"}`}
        onClose={() => setPowerModal(null)}
      >
        <p className="text-sm text-[var(--text-secondary)] mb-5 leading-relaxed">
          Are you sure you want to {powerModal} the Raspberry Pi host? Active SSH sessions, Docker
          containers, and camera streams will be interrupted.
        </p>
        <div className="flex justify-end gap-2 text-xs">
          <button onClick={() => setPowerModal(null)} className="btn-secondary px-4 py-2">
            Cancel
          </button>
          <button
            onClick={handlePowerConfirm}
            className="px-4 py-2 rounded-lg bg-rose-500 text-white font-medium hover:bg-rose-600 cursor-pointer"
          >
            Confirm {powerModal === "reboot" ? "Reboot" : "Shutdown"}
          </button>
        </div>
      </Modal>
    </div>
  );
}
