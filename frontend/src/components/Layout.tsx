import { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  Camera,
  Cpu,
  Film,
  LayoutDashboard,
  Menu,
  Moon,
  Server,
  Sun,
  Thermometer,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import type { LiveTelemetryState } from "../lib/useTelemetry";

const NAV_ITEMS = [
  { to: "/", label: "Overview", icon: LayoutDashboard },
  { to: "/system", label: "Pi Telemetry", icon: Cpu },
  { to: "/environment", label: "Environment", icon: Thermometer },
  { to: "/camera", label: "Live Camera", icon: Camera },
  { to: "/recordings", label: "Recordings", icon: Film },
  { to: "/services", label: "Services & Docker", icon: Server },
  { to: "/homelab", label: "Home Server Hub", icon: Wrench },
];

interface LayoutProps {
  telemetry: LiveTelemetryState;
  children: React.ReactNode;
}

export function Layout({ telemetry, children }: LayoutProps) {
  const { host, alerts, info, connected } = telemetry;
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    return (localStorage.getItem("pi-station-theme") as "dark" | "light") || "dark";
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("pi-station-theme", theme);
  }, [theme]);

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < NAV_ITEMS.length) {
        navigate(NAV_ITEMS[idx].to);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const tempVal = host?.temp_c;
  const tempTone =
    tempVal == null
      ? "text-[var(--text-secondary)]"
      : tempVal >= 80
      ? "text-[var(--accent-rose)]"
      : tempVal >= 68
      ? "text-[var(--accent-amber)]"
      : "text-[var(--accent-emerald)]";

  const hasPowerIssue = Boolean(host?.rpi?.under_voltage_now || host?.rpi?.throttled_now);

  return (
    <div className="min-h-screen app-canvas flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-[var(--bg-sidebar)]/95 backdrop-blur-xl border-r border-[var(--border-subtle)] flex flex-col transition-transform duration-200 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        {/* Brand */}
        <div className="h-14 px-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-[var(--bg-surface)] border border-[var(--border-strong)] flex items-center justify-center">
              <Activity className="w-3.5 h-3.5 text-[var(--text-primary)]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                Pi Station
              </span>
              <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                v{info?.version || "2.0"}
              </span>
            </div>
          </div>
          <button
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1.5 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-2.5 py-3 space-y-0.5 overflow-y-auto">
          {NAV_ITEMS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                className={({ isActive }) =>
                  `group flex items-center justify-between px-2.5 py-2 rounded-md text-[13px] font-medium transition-colors ${
                    isActive
                      ? "bg-white/[0.08] text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.04]"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="flex items-center gap-2.5">
                      <Icon
                        className={`w-4 h-4 transition-colors ${
                          isActive
                            ? "text-[var(--text-primary)]"
                            : "text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]"
                        }`}
                      />
                      <span>{item.label}</span>
                    </span>
                    <span className="font-mono-num text-[10px] text-[var(--text-muted)] opacity-0 group-hover:opacity-60 transition-opacity">
                      {idx + 1}
                    </span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Host Status Card */}
        <div className="p-3 border-t border-[var(--border-subtle)]">
          <div className="surface-tile p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-num text-xs font-medium text-[var(--text-primary)] truncate">
                {host?.hostname || "connecting…"}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                <span className={`status-dot ${connected ? "dot-emerald animate-live" : "dot-amber"}`} />
                {connected ? "Live" : "Sync"}
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)] truncate">
              {host?.model || "Raspberry Pi"}
            </div>
            {host?.demo && (
              <div className="inline-flex items-center px-1.5 py-0.5 rounded-sm bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[10px] font-mono-num">
                DEMO MODE
              </div>
            )}
          </div>
        </div>
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 h-14 bg-[var(--bg-canvas)]/85 backdrop-blur-md border-b border-[var(--border-subtle)] px-4 lg:px-7 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                {info?.station_name || "Pi Station"}
              </span>
              {info?.location && (
                <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-sm text-xs bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] truncate">
                  {info.location}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Compact Status Bar */}
            <div className="hidden md:flex items-center gap-3 px-3 py-1 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-mono-num">
              <span className="flex items-center gap-1.5">
                <span className="text-[var(--text-muted)]">CPU</span>
                <span className="font-medium text-[var(--text-primary)]">
                  {host?.cpu_pct != null ? `${host.cpu_pct.toFixed(0)}%` : "—"}
                </span>
              </span>
              <span className="text-[var(--border-strong)]">/</span>
              <span className="flex items-center gap-1.5">
                <span className="text-[var(--text-muted)]">SoC</span>
                <span className={`font-medium ${tempTone}`}>
                  {tempVal != null ? `${tempVal.toFixed(1)}°C` : "—"}
                </span>
              </span>
              <span className="text-[var(--border-strong)]">/</span>
              <span className="flex items-center gap-1.5">
                <span className="text-[var(--text-muted)]">RAM</span>
                <span className="font-medium text-[var(--text-primary)]">
                  {host?.mem_pct != null ? `${host.mem_pct.toFixed(0)}%` : "—"}
                </span>
              </span>
              {host?.rpi?.available && (
                <>
                  <span className="text-[var(--border-strong)]">/</span>
                  <span
                    className={`flex items-center gap-1 ${
                      hasPowerIssue ? "text-[var(--accent-rose)]" : "text-[var(--accent-emerald)]"
                    }`}
                  >
                    <Zap className="w-3 h-3" />
                    {hasPowerIssue ? "Throttle" : "OK"}
                  </span>
                </>
              )}
            </div>

            {alerts.length > 0 && (
              <NavLink
                to="/system"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-amber-500/30 bg-amber-500/10 text-[var(--accent-amber)] text-xs font-medium"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                {alerts.length}
              </NavLink>
            )}

            <span className="hidden sm:inline font-mono-num text-xs text-[var(--text-muted)] px-1">
              {clock.toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })}
            </span>

            <button
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              title={theme === "dark" ? "Switch to Light mode" : "Switch to Dark mode"}
              className="p-1.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 lg:p-7 max-w-[1480px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
