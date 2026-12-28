import { useCallback, useEffect, useState } from "react";
import {
  Box,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Server,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import type { AppConfig, DockerContainer, ServiceItem } from "../types/api";
import { apiGet, apiSend } from "../lib/api";
import { fmtBytes } from "../lib/format";
import { Modal } from "../components/Modal";

export function ServicesPage() {
  const [tab, setTab] = useState<"systemd" | "docker">("systemd");
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [svcActionsEnabled, setSvcActionsEnabled] = useState(true);
  const [containers, setContainers] = useState<DockerContainer[]>([]);
  const [dockerAvailable, setDockerAvailable] = useState(true);
  const [dockerMsg, setDockerMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [newUnit, setNewUnit] = useState("");
  const [trackedUnits, setTrackedUnits] = useState<string[]>([]);

  const [logModal, setLogModal] = useState<{
    open: boolean;
    title: string;
    subtitle: string;
    lines: string[];
    loading: boolean;
  }>({ open: false, title: "", subtitle: "", lines: [], loading: false });

  const loadAll = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    try {
      const [svcRes, docRes, cfgRes] = await Promise.all([
        apiGet<{ services: ServiceItem[]; actions_enabled: boolean }>("/api/services"),
        apiGet<{ available: boolean; containers: DockerContainer[]; message?: string }>(
          `/api/docker/containers${forceRefresh ? "?refresh=true" : ""}`
        ),
        apiGet<AppConfig>("/api/config").catch(() => null),
      ]);
      setServices(svcRes.services || []);
      setSvcActionsEnabled(Boolean(svcRes.actions_enabled));
      setDockerAvailable(Boolean(docRes.available));
      setContainers(docRes.containers || []);
      setDockerMsg(docRes.message || null);
      if (cfgRes?.tracked_services) setTrackedUnits(cfgRes.tracked_services);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleTrackUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    let unit = newUnit.trim();
    if (!unit) return;
    if (!unit.endsWith(".service")) unit += ".service";
    if (trackedUnits.includes(unit)) {
      setFeedback(`${unit} is already tracked`);
      return;
    }
    try {
      const updated = [...trackedUnits, unit];
      await apiSend<AppConfig>("/api/config", "PUT", { tracked_services: updated });
      setNewUnit("");
      setFeedback(`Added ${unit} to tracked systemd units`);
      await loadAll(false);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Failed to track service");
    }
  };

  const handleUntrackUnit = async (unit: string) => {
    try {
      const updated = trackedUnits.filter((u) => u !== unit);
      await apiSend<AppConfig>("/api/config", "PUT", { tracked_services: updated });
      setFeedback(`Removed ${unit} from tracked services`);
      await loadAll(false);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Failed to remove service");
    }
  };

  const handleServiceAction = async (unit: string, action: "start" | "stop" | "restart") => {
    setBusyKey(`${unit}:${action}`);
    setFeedback(null);
    try {
      await apiSend(`/api/services/${encodeURIComponent(unit)}/${action}`, "POST");
      setFeedback(`Dispatched ${action} for ${unit}`);
      await loadAll(false);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusyKey(null);
    }
  };

  const handleContainerAction = async (
    id: string,
    name: string,
    action: "start" | "stop" | "restart"
  ) => {
    setBusyKey(`${id}:${action}`);
    setFeedback(null);
    try {
      await apiSend(`/api/docker/containers/${encodeURIComponent(id)}/${action}`, "POST");
      setFeedback(`Container ${name}: ${action} complete`);
      await loadAll(true);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Container action failed");
    } finally {
      setBusyKey(null);
    }
  };

  const openLogs = async (kind: "systemd" | "docker", id: string, label: string) => {
    setLogModal({
      open: true,
      title: `${label} Logs`,
      subtitle: kind === "systemd" ? `journalctl -u ${id}` : `docker logs --tail 120 ${id}`,
      lines: [],
      loading: true,
    });
    try {
      const url =
        kind === "systemd"
          ? `/api/services/${encodeURIComponent(id)}/logs?lines=120`
          : `/api/docker/containers/${encodeURIComponent(id)}/logs?tail=120`;
      const res = await apiGet<{ lines: string[] }>(url);
      setLogModal((prev) => ({ ...prev, lines: res.lines || [], loading: false }));
    } catch (err) {
      setLogModal((prev) => ({
        ...prev,
        lines: [err instanceof Error ? err.message : "Failed to load logs"],
        loading: false,
      }));
    }
  };

  const activeSvcCount = services.filter((s) => s.active === "active").length;
  const runningDockerCount = containers.filter((c) => c.state === "running").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Services &amp; Docker
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Inspect systemd daemons, container health, and live logs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex p-0.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)]">
            <button
              onClick={() => setTab("systemd")}
              className={`px-3 py-1.5 rounded-sm text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer ${
                tab === "systemd"
                  ? "bg-[var(--text-primary)] text-[var(--bg-canvas)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Server className="w-3.5 h-3.5" />
              Systemd ({activeSvcCount}/{services.length})
            </button>
            <button
              onClick={() => setTab("docker")}
              className={`px-3 py-1.5 rounded-sm text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer ${
                tab === "docker"
                  ? "bg-[var(--text-primary)] text-[var(--bg-canvas)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              Docker ({runningDockerCount}/{containers.length})
            </button>
          </div>
          <button
            onClick={() => loadAll(true)}
            className="btn-secondary p-2"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {feedback && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-xs font-medium text-[var(--accent-emerald)]">
          {feedback}
        </div>
      )}

      {tab === "systemd" ? (
        <div className="space-y-4">
          <form onSubmit={handleTrackUnit} className="card p-3.5 flex flex-wrap items-center gap-2.5">
            <input
              value={newUnit}
              onChange={(e) => setNewUnit(e.target.value)}
              placeholder="Track another systemd unit (e.g. k3s.service or smbd.service)"
              className="input-field flex-1 min-w-[220px] px-3.5 py-2 text-xs"
            />
            <button
              type="submit"
              className="btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Track Service
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {services.map((svc) => {
              const isUp = svc.active === "active";
              return (
                <div key={svc.unit} className="card p-5 flex flex-col justify-between gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`status-dot ${
                            isUp ? "dot-emerald" : svc.available ? "dot-amber" : "dot-muted"
                          }`}
                        />
                        <span className="font-mono-num text-sm font-semibold text-[var(--text-primary)] truncate">
                          {svc.unit}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] mt-1 truncate">
                        {svc.description}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-sm text-[11px] font-medium border ${
                          isUp
                            ? "border-emerald-500/25 bg-emerald-500/10 text-[var(--accent-emerald)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                        }`}
                      >
                        {svc.active}
                      </span>
                      <button
                        onClick={() => handleUntrackUnit(svc.unit)}
                        title="Remove from tracked list"
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--accent-rose)] hover:bg-rose-500/10 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3.5 border-t border-[var(--border-subtle)] text-xs">
                    <div className="flex items-center gap-3 font-mono-num text-[11px] text-[var(--text-muted)]">
                      <span>PID {svc.pid ?? "—"}</span>
                      <span>{svc.memory_bytes ? fmtBytes(svc.memory_bytes) : "—"}</span>
                      {svc.restarts > 0 && (
                        <span className="text-[var(--accent-amber)]">{svc.restarts} restarts</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => openLogs("systemd", svc.unit, svc.unit)}
                        className="btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5"
                      >
                        <Terminal className="w-3.5 h-3.5" />
                        Logs
                      </button>
                      {svcActionsEnabled && svc.available && (
                        isUp ? (
                          <button
                            disabled={busyKey !== null}
                            onClick={() => handleServiceAction(svc.unit, "restart")}
                            className="btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-40"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                            Restart
                          </button>
                        ) : (
                          <button
                            disabled={busyKey !== null}
                            onClick={() => handleServiceAction(svc.unit, "start")}
                            className="btn-primary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-40"
                          >
                            <Play className="w-3.5 h-3.5" />
                            Start
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : !dockerAvailable ? (
        <div className="card p-10 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[var(--bg-surface)] flex items-center justify-center mx-auto mb-3">
            <Box className="w-6 h-6 text-[var(--text-muted)]" />
          </div>
          <div className="text-sm font-semibold text-[var(--text-primary)] mb-1">
            Docker Engine Not Detected
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {dockerMsg || "Install Docker and grant your user docker group permissions to monitor containers."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {containers.map((c) => {
            const running = c.state === "running";
            return (
              <div key={c.id} className="card p-5 flex flex-col justify-between gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5">
                      <span className={`status-dot ${running ? "dot-sky" : "dot-muted"}`} />
                      <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {c.name}
                      </span>
                      <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                        {c.id}
                      </span>
                    </div>
                    <div className="font-mono-num text-xs text-[var(--text-secondary)] mt-1 truncate">
                      {c.image}
                    </div>
                    {c.ports && (
                      <div className="font-mono-num text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                        {c.ports}
                      </div>
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-sm text-[11px] font-medium border shrink-0 capitalize ${
                      running
                        ? "border-emerald-500/25 bg-emerald-500/10 text-[var(--accent-emerald)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                    }`}
                  >
                    {c.state}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3.5 border-t border-[var(--border-subtle)] text-xs">
                  <div className="flex items-center gap-3 font-mono-num text-[11px] text-[var(--text-secondary)]">
                    <span>CPU {c.cpu_pct.toFixed(1)}%</span>
                    <span>{c.mem_usage}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => openLogs("docker", c.id, c.name)}
                      className="btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5"
                    >
                      <Terminal className="w-3.5 h-3.5" />
                      Logs
                    </button>
                    {running ? (
                      <>
                        <button
                          disabled={busyKey !== null}
                          onClick={() => handleContainerAction(c.id, c.name, "restart")}
                          className="btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                          Restart
                        </button>
                        <button
                          disabled={busyKey !== null}
                          onClick={() => handleContainerAction(c.id, c.name, "stop")}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-rose-500/12 text-[var(--accent-rose)] hover:bg-rose-500/20 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Square className="w-3 h-3" />
                          Stop
                        </button>
                      </>
                    ) : (
                      <button
                        disabled={busyKey !== null}
                        onClick={() => handleContainerAction(c.id, c.name, "start")}
                        className="btn-primary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Start
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={logModal.open}
        title={logModal.title}
        subtitle={logModal.subtitle}
        wide
        onClose={() => setLogModal((p) => ({ ...p, open: false }))}
      >
        <pre className="rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] p-4 text-xs font-mono-num text-[var(--text-secondary)] overflow-x-auto max-h-[60vh] whitespace-pre-wrap leading-relaxed">
          {logModal.loading
            ? "Loading logs…"
            : logModal.lines.length
            ? logModal.lines.join("\n")
            : "No log output returned."}
        </pre>
      </Modal>
    </div>
  );
}
